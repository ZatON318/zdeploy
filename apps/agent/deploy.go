package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type deploySource struct {
	Kind    string `json:"kind"`
	RepoURL string `json:"repoUrl"`
	Branch  string `json:"branch"`
	Image   string `json:"image"`
}

type deployBuild struct {
	Dockerfile string `json:"dockerfile"`
	Context    string `json:"context"`
}

type DeployJob struct {
	InstallID    string            `json:"installId"`
	DeploymentID string            `json:"deploymentId"`
	ServiceID    string            `json:"serviceId"`
	ServiceName  string            `json:"serviceName"`
	Slot         string            `json:"slot"`
	Image        string            `json:"image"`
	BindIP       string            `json:"bindIp"`
	HostPort     int               `json:"hostPort"`
	InternalPort int               `json:"internalPort"`
	Source       deploySource      `json:"source"`
	Build        deployBuild       `json:"build"`
	Env          map[string]string `json:"env"`
}

type eventWriter struct {
	mu      sync.Mutex
	writer  io.Writer
	flusher http.Flusher
}

func newEventWriter(w http.ResponseWriter) *eventWriter {
	flusher, _ := w.(http.Flusher)
	return &eventWriter{writer: w, flusher: flusher}
}

func (e *eventWriter) write(payload any) {
	e.mu.Lock()
	defer e.mu.Unlock()

	data, err := json.Marshal(payload)
	if err != nil {
		return
	}
	data = append(data, '\n')

	if _, err := e.writer.Write(data); err != nil {
		return
	}
	if e.flusher != nil {
		e.flusher.Flush()
	}
}

func (e *eventWriter) log(message string) {
	e.write(map[string]string{"type": "log", "message": message})
}

func (e *eventWriter) result(ok bool, containerID, containerName, errMessage string) {
	e.write(map[string]any{
		"type":          "result",
		"ok":            ok,
		"containerId":   containerID,
		"containerName": containerName,
		"error":         errMessage,
	})
}

// lineWriter turns arbitrary command output into complete log lines.
type lineWriter struct {
	mu   sync.Mutex
	buf  []byte
	sink func(string)
}

func newLineWriter(sink func(string)) *lineWriter {
	return &lineWriter{sink: sink}
}

func (l *lineWriter) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()

	l.buf = append(l.buf, p...)

	for {
		index := bytes.IndexByte(l.buf, '\n')
		if index < 0 {
			break
		}
		line := strings.TrimRight(string(l.buf[:index]), "\r")
		l.buf = l.buf[index+1:]
		if line != "" {
			l.sink(line)
		}
	}

	return len(p), nil
}

func (l *lineWriter) Flush() {
	l.mu.Lock()
	defer l.mu.Unlock()

	if len(l.buf) > 0 {
		line := strings.TrimRight(string(l.buf), "\r")
		l.buf = nil
		if line != "" {
			l.sink(line)
		}
	}
}

func handleDeploy(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
		return
	}

	var job DeployJob
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	if err := decoder.Decode(&job); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid job payload"})
		return
	}

	if err := validateJob(job); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}

	w.Header().Set("Content-Type", "application/x-ndjson")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	events := newEventWriter(w)

	containerID, containerName, err := deploy(r.Context(), events, job)
	if err != nil {
		events.log("Deploy failed: " + err.Error())
		events.result(false, "", "", err.Error())
		return
	}

	events.result(true, containerID, containerName, "")
}

func validateJob(job DeployJob) error {
	switch {
	case job.InstallID == "":
		return fmt.Errorf("installId is required")
	case job.DeploymentID == "":
		return fmt.Errorf("deploymentId is required")
	case job.ServiceID == "":
		return fmt.Errorf("serviceId is required")
	case job.Image == "":
		return fmt.Errorf("image is required")
	case job.Slot != "blue" && job.Slot != "green":
		return fmt.Errorf("slot must be blue or green")
	case net.ParseIP(job.BindIP) == nil:
		return fmt.Errorf("bindIp must be an IP address")
	case job.HostPort < 1 || job.HostPort > 65535:
		return fmt.Errorf("hostPort out of range")
	case job.InternalPort < 1 || job.InternalPort > 65535:
		return fmt.Errorf("internalPort out of range")
	case job.Source.Kind != "git" && job.Source.Kind != "image":
		return fmt.Errorf("source.kind must be git or image")
	case job.Source.Kind == "git" && job.Source.RepoURL == "":
		return fmt.Errorf("source.repoUrl is required for git sources")
	}
	return nil
}

func deploy(ctx context.Context, events *eventWriter, job DeployJob) (string, string, error) {
	events.log(fmt.Sprintf("zdeploy-agent %s · deploy %s", version, job.DeploymentID))
	events.log(fmt.Sprintf("Checking host port %s:%d", job.BindIP, job.HostPort))

	if err := ensurePortFree(job.BindIP, job.HostPort); err != nil {
		return "", "", err
	}

	workDir, cleanup, err := prepareSource(ctx, events, job)
	if err != nil {
		return "", "", err
	}
	defer cleanup()

	containerName := buildContainerName(job)

	switch job.Source.Kind {
	case "git":
		if err := buildImage(ctx, events, workDir, job); err != nil {
			return "", "", err
		}
	case "image":
		events.log("Pulling image " + job.Source.Image)
		if err := runStreaming(ctx, events, "", "docker", "pull", job.Source.Image); err != nil {
			return "", "", err
		}
	}

	addLabels := []string{
		"--label", "io.zdeploy.managed=true",
		"--label", "io.zdeploy.role=app",
		"--label", "io.zdeploy.install=" + job.InstallID,
		"--label", "io.zdeploy.service=" + job.ServiceID,
		"--label", "io.zdeploy.deployment=" + job.DeploymentID,
		"--label", "io.zdeploy.slot=" + job.Slot,
		"--label", "io.zdeploy.app=" + sanitizeName(job.ServiceName),
	}

	args := []string{"run", "-d", "--name", containerName, "--restart", "unless-stopped"}
	args = append(args, addLabels...)
	args = append(args, "-p", fmt.Sprintf("%s:%d:%d", job.BindIP, job.HostPort, job.InternalPort))

	envKeys := make([]string, 0, len(job.Env))
	for key := range job.Env {
		envKeys = append(envKeys, key)
	}
	sort.Strings(envKeys)
	for _, key := range envKeys {
		args = append(args, "-e", key+"="+job.Env[key])
	}

	args = append(args, job.Image)

	// A leftover container with the same name would make the run fail.
	_ = runQuiet(ctx, "docker", "rm", "-f", containerName)

	events.log("Starting container " + containerName)
	containerID, err := runCapture(ctx, "docker", args...)
	if err != nil {
		return "", "", fmt.Errorf("docker run failed: %w", err)
	}

	containerID = strings.TrimSpace(containerID)
	events.log("Container started: " + shortID(containerID))

	return containerID, containerName, nil
}

func prepareSource(ctx context.Context, events *eventWriter, job DeployJob) (string, func(), error) {
	if job.Source.Kind == "image" {
		return "", func() {}, nil
	}

	workDir, err := os.MkdirTemp("", "zdeploy-build-*")
	if err != nil {
		return "", func() {}, fmt.Errorf("could not create build directory: %w", err)
	}
	cleanup := func() { _ = os.RemoveAll(workDir) }

	args := []string{"clone", "--depth", "1"}
	if job.Source.Branch != "" {
		args = append(args, "--branch", job.Source.Branch, "--single-branch")
	}
	args = append(args, job.Source.RepoURL, workDir)

	events.log("Cloning repository")
	if err := runStreaming(ctx, events, "", "git", args...); err != nil {
		cleanup()
		return "", func() {}, err
	}

	return workDir, cleanup, nil
}

func buildImage(ctx context.Context, events *eventWriter, workDir string, job DeployJob) error {
	contextDir := filepath.Clean(filepath.Join(workDir, job.Build.Context))
	rel, err := filepath.Rel(workDir, contextDir)
	if err != nil || strings.HasPrefix(rel, "..") {
		return fmt.Errorf("build context escapes the repository")
	}

	dockerfile := job.Build.Dockerfile
	if dockerfile == "" {
		dockerfile = "Dockerfile"
	}
	dockerfilePath := filepath.Join(contextDir, dockerfile)

	if _, err := os.Stat(dockerfilePath); err != nil {
		return fmt.Errorf("Dockerfile not found at %s", dockerfile)
	}

	events.log("Building image " + job.Image)
	err = runStreaming(ctx, events, "",
		"docker", "build",
		"-t", job.Image,
		"-f", dockerfilePath,
		contextDir,
	)
	if err != nil {
		return fmt.Errorf("docker build failed: %w", err)
	}

	return nil
}

func ensurePortFree(bindIP string, port int) error {
	address := net.JoinHostPort(bindIP, strconv.Itoa(port))
	listener, err := net.Listen("tcp", address)
	if err != nil {
		return fmt.Errorf("host port %s is not available: %w", address, err)
	}
	return listener.Close()
}

func sanitizeName(value string) string {
	lower := strings.ToLower(value)
	var builder strings.Builder
	for _, char := range lower {
		switch {
		case char >= 'a' && char <= 'z':
			builder.WriteRune(char)
		case char >= '0' && char <= '9':
			builder.WriteRune(char)
		case char == '-' || char == '_' || char == '.':
			builder.WriteRune(char)
		default:
			builder.WriteRune('-')
		}
	}

	name := strings.Trim(builder.String(), "-._")
	if name == "" {
		name = "app"
	}
	if len(name) > 40 {
		name = name[:40]
	}
	return name
}

func buildContainerName(job DeployJob) string {
	return fmt.Sprintf("zdeploy-%s-%s-%s", sanitizeName(job.ServiceName), job.Slot, shortID(job.DeploymentID))
}

func shortID(id string) string {
	if len(id) > 12 {
		return id[:12]
	}
	return id
}

func runStreaming(ctx context.Context, events *eventWriter, dir, name string, args ...string) error {
	cmd := exec.CommandContext(ctx, name, args...)
	if dir != "" {
		cmd.Dir = dir
	}

	writer := newLineWriter(events.log)
	cmd.Stdout = writer
	cmd.Stderr = writer

	err := cmd.Run()
	writer.Flush()

	if err != nil {
		return fmt.Errorf("%s failed: %w", name, err)
	}
	return nil
}

func runCapture(ctx context.Context, name string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, name, args...)

	var stdout bytes.Buffer
	var stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	if err := cmd.Run(); err != nil {
		message := strings.TrimSpace(stderr.String())
		if message == "" {
			message = strings.TrimSpace(stdout.String())
		}
		if message == "" {
			message = err.Error()
		}
		return "", fmt.Errorf("%s", message)
	}

	return stdout.String(), nil
}

func runQuiet(ctx context.Context, name string, args ...string) error {
	cmd := exec.CommandContext(ctx, name, args...)
	return cmd.Run()
}

func dockerServerVersion(ctx context.Context) (string, error) {
	callCtx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()

	cmd := exec.CommandContext(callCtx, "docker", "version", "--format", "{{.Server.Version}}")
	output, err := cmd.Output()
	if err != nil {
		return "", fmt.Errorf("docker daemon unavailable: %w", err)
	}
	return strings.TrimSpace(string(output)), nil
}

/* -------------------------------------------------------------------------- */
/* Teardown                                                                    */
/* -------------------------------------------------------------------------- */

type teardownRequest struct {
	ServiceID        string `json:"serviceId"`
	KeepDeploymentID string `json:"keepDeploymentId"`
}

func handleTeardown(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
		return
	}

	var request teardownRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&request); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	if request.ServiceID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "serviceId is required"})
		return
	}

	removed, err := teardownService(r.Context(), request.ServiceID, request.KeepDeploymentID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}

	writeJSON(w, http.StatusOK, map[string]int{"removed": removed})
}

func teardownService(ctx context.Context, serviceID, keepDeploymentID string) (int, error) {
	output, err := runCapture(ctx, "docker", "ps", "-a",
		"--filter", "label=io.zdeploy.managed=true",
		"--filter", "label=io.zdeploy.service="+serviceID,
		"--format", "{{.ID}}\t{{.Label \"io.zdeploy.deployment\"}}",
	)
	if err != nil {
		return 0, err
	}

	removed := 0
	scanner := bufio.NewScanner(strings.NewReader(output))
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		fields := strings.SplitN(line, "\t", 2)
		if len(fields) < 2 {
			continue
		}
		id, deploymentID := fields[0], fields[1]
		if deploymentID == keepDeploymentID {
			continue
		}
		if err := runQuiet(ctx, "docker", "rm", "-f", id); err != nil {
			log.Printf("could not remove container %s: %v", shortID(id), err)
			continue
		}
		removed++
	}

	return removed, nil
}

/* -------------------------------------------------------------------------- */
/* Container inventory                                                         */
/* -------------------------------------------------------------------------- */

type containerInfo struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	State        string `json:"state"`
	ServiceID    string `json:"serviceId,omitempty"`
	DeploymentID string `json:"deploymentId,omitempty"`
	Slot         string `json:"slot,omitempty"`
}

func handleContainers(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "GET required"})
		return
	}

	args := []string{"ps", "-a",
		"--filter", "label=io.zdeploy.managed=true",
		"--format", "{{.ID}}\t{{.Names}}\t{{.State}}\t{{.Label \"io.zdeploy.service\"}}\t{{.Label \"io.zdeploy.deployment\"}}\t{{.Label \"io.zdeploy.slot\"}}",
	}

	if serviceID := r.URL.Query().Get("serviceId"); serviceID != "" {
		args = append(args, "--filter", "label=io.zdeploy.service="+serviceID)
	}

	output, err := runCapture(r.Context(), "docker", args...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}

	containers := make([]containerInfo, 0)
	scanner := bufio.NewScanner(strings.NewReader(output))
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		fields := strings.Split(line, "\t")
		if len(fields) < 6 {
			continue
		}
		containers = append(containers, containerInfo{
			ID:           fields[0],
			Name:         fields[1],
			State:        fields[2],
			ServiceID:    fields[3],
			DeploymentID: fields[4],
			Slot:         fields[5],
		})
	}

	writeJSON(w, http.StatusOK, containers)
}
