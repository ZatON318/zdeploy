package main

import (
	"context"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"fmt"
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

type HTTPRoute struct {
	ID              string `json:"id"`
	Domain          string `json:"domain"`
	Upstream        string `json:"upstream"`
	TLS             string `json:"tls"`
	RedirectToHTTPS bool   `json:"redirectToHttps"`
}

type StreamRoute struct {
	ID         string `json:"id"`
	Protocol   string `json:"protocol"`
	PublicPort int    `json:"publicPort"`
	Upstream   string `json:"upstream"`
}

type Config struct {
	Revision     int64         `json:"revision"`
	ACMEEmail    string        `json:"acmeEmail,omitempty"`
	HTTPRoutes   []HTTPRoute   `json:"httpRoutes"`
	StreamRoutes []StreamRoute `json:"streamRoutes"`
}

type ApplyResult struct {
	Revision     int64    `json:"revision"`
	AppliedAt    string   `json:"appliedAt"`
	NginxOK      bool     `json:"nginxOk"`
	ActiveRoutes int      `json:"activeRoutes"`
	Warnings     []string `json:"warnings"`
	Message      string   `json:"message,omitempty"`
}

type CertInfo struct {
	Domain   string `json:"domain"`
	NotAfter string `json:"notAfter,omitempty"`
	Valid    bool   `json:"valid"`
}

type Edge struct {
	opts      Options
	mu        sync.Mutex
	current   Config
	nginxOK   bool
	lastApply string
	warnings  []string
}

func NewEdge(opts Options) *Edge {
	return &Edge{opts: opts, current: Config{}}
}

func (e *Edge) statePath() string     { return filepath.Join(e.opts.DataDir, "state.json") }
func (e *Edge) nginxDir() string      { return filepath.Join(e.opts.DataDir, "nginx") }
func (e *Edge) nginxConfig() string   { return filepath.Join(e.nginxDir(), "nginx.conf") }
func (e *Edge) nginxPrefix() string   { return e.nginxDir() + string(os.PathSeparator) }
func (e *Edge) webroot() string       { return filepath.Join(e.opts.DataDir, "acme") }
func (e *Edge) certDirFor(domain string) string {
	return filepath.Join(e.opts.CertDir, "live", domain)
}
func (e *Edge) certPath(domain string) string {
	return filepath.Join(e.certDirFor(domain), "fullchain.pem")
}
func (e *Edge) keyPath(domain string) string {
	return filepath.Join(e.certDirFor(domain), "privkey.pem")
}

func (e *Edge) LoadState() error {
	data, err := os.ReadFile(e.statePath())
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}

	var cfg Config
	if err := json.Unmarshal(data, &cfg); err != nil {
		return err
	}

	e.current = cfg
	return nil
}

func (e *Edge) saveState(cfg Config) {
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return
	}
	if err := ensureDir(e.opts.DataDir); err != nil {
		log.Printf("could not create data dir: %v", err)
		return
	}
	if err := os.WriteFile(e.statePath(), data, 0o600); err != nil {
		log.Printf("could not persist state: %v", err)
	}
}

func (e *Edge) StartNginx() error {
	e.mu.Lock()
	defer e.mu.Unlock()

	if err := e.renderAndReloadLocked(e.current); err != nil {
		return err
	}

	e.nginxOK = true
	return nil
}

func (e *Edge) Apply(ctx context.Context, cfg Config) ApplyResult {
	e.mu.Lock()
	defer e.mu.Unlock()

	result := ApplyResult{
		Revision:  cfg.Revision,
		AppliedAt: now(),
		Warnings:  []string{},
	}

	if err := validateConfig(cfg); err != nil {
		result.Message = err.Error()
		result.NginxOK = e.nginxOK
		return result
	}

	if cfg.Revision < e.current.Revision {
		result.Revision = e.current.Revision
		result.Message = "stale revision ignored"
		result.NginxOK = e.nginxOK
		return result
	}

	previous := e.current
	e.current = cfg

	// First pass: HTTP routes plus TLS blocks for certificates that already
	// exist. This also brings up the catch-all ACME webroot.
	if err := e.renderAndReloadLocked(cfg); err != nil {
		e.current = previous
		result.Message = "nginx rejected the config: " + err.Error()
		result.NginxOK = e.nginxOK
		return result
	}

	warnings := []string{}
	if len(cfg.StreamRoutes) > 0 && !e.supportsStream() {
		warnings = append(warnings, "nginx has no stream module; stream routes were skipped")
	}
	warnings = append(warnings, e.ensureCertificates(ctx, cfg)...)

	// Second pass: include the freshly issued certificates.
	if err := e.renderAndReloadLocked(cfg); err != nil {
		result.Message = "nginx reload failed: " + err.Error()
		result.Warnings = warnings
		result.NginxOK = false
		return result
	}

	e.nginxOK = true
	e.lastApply = result.AppliedAt
	e.warnings = warnings
	e.saveState(cfg)

	result.NginxOK = true
	result.ActiveRoutes = len(cfg.HTTPRoutes)
	result.Warnings = warnings
	return result
}

func (e *Edge) StopNginx() {
	cmd := exec.Command(e.opts.NginxBin, "-s", "quit", "-c", e.nginxConfig(), "-p", e.nginxPrefix())
	if err := cmd.Run(); err != nil {
		log.Printf("could not stop nginx: %v", err)
	}
}

func (e *Edge) ensureCertificates(ctx context.Context, cfg Config) []string {
	warnings := []string{}

	if e.opts.Mode != "dedicated" {
		return warnings
	}

	email := strings.TrimSpace(cfg.ACMEEmail)
	if email == "" {
		email = strings.TrimSpace(e.opts.ACMEEmail)
	}

	var domains []string
	seen := map[string]bool{}
	for _, route := range cfg.HTTPRoutes {
		if route.TLS != "http01" || seen[route.Domain] {
			continue
		}
		seen[route.Domain] = true
		domains = append(domains, route.Domain)
	}
	sort.Strings(domains)

	for _, domain := range domains {
		if !e.certNeedsRenewal(domain) {
			continue
		}
		if email == "" {
			warnings = append(warnings, fmt.Sprintf("%s: ACME email is not configured; serving HTTP only", domain))
			continue
		}

		callCtx, cancel := context.WithTimeout(ctx, 4*time.Minute)
		cmd := exec.CommandContext(callCtx,
			e.opts.CertbotBin, "certonly",
			"--webroot", "-w", e.webroot(),
			"--cert-name", domain,
			"-d", domain,
			"--email", email,
			"--agree-tos",
			"--non-interactive",
			"--keep-until-expiring",
		)
		output, err := cmd.CombinedOutput()
		cancel()

		if err != nil {
			log.Printf("certbot failed for %s: %v\n%s", domain, err, string(output))
			warnings = append(warnings, fmt.Sprintf("%s: certificate request failed (serving HTTP only): %s", domain, tail(string(output), 400)))
			continue
		}

		if !e.certExists(domain) {
			warnings = append(warnings, fmt.Sprintf("%s: certbot succeeded but no certificate is present", domain))
		}
	}

	return warnings
}

func (e *Edge) certNeedsRenewal(domain string) bool {
	path := e.certPath(domain)
	if !e.certExists(domain) {
		return true
	}

	data, err := os.ReadFile(path)
	if err != nil {
		return true
	}
	block, _ := pem.Decode(data)
	if block == nil {
		return true
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return true
	}

	return time.Until(cert.NotAfter) < 30*24*time.Hour
}

func (e *Edge) certExists(domain string) bool {
	certInfo, err := os.Stat(e.certPath(domain))
	if err != nil || certInfo.Size() == 0 {
		return false
	}
	keyInfo, err := os.Stat(e.keyPath(domain))
	return err == nil && keyInfo.Size() > 0
}

func (e *Edge) certificateStatus() []CertInfo {
	result := []CertInfo{}
	entries, err := os.ReadDir(filepath.Join(e.opts.CertDir, "live"))
	if err != nil {
		return result
	}

	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		domain := entry.Name()
		data, err := os.ReadFile(e.certPath(domain))
		if err != nil {
			result = append(result, CertInfo{Domain: domain})
			continue
		}
		block, _ := pem.Decode(data)
		if block == nil {
			result = append(result, CertInfo{Domain: domain})
			continue
		}
		cert, err := x509.ParseCertificate(block.Bytes)
		if err != nil {
			result = append(result, CertInfo{Domain: domain})
			continue
		}
		result = append(result, CertInfo{
			Domain:   domain,
			NotAfter: cert.NotAfter.UTC().Format(time.RFC3339),
			Valid:    time.Now().Before(cert.NotAfter),
		})
	}

	return result
}

func (e *Edge) RenewLoop() {
	ticker := time.NewTicker(12 * time.Hour)
	defer ticker.Stop()

	for range ticker.C {
		if e.opts.Mode != "dedicated" {
			continue
		}

		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
		cmd := exec.CommandContext(ctx, e.opts.CertbotBin, "renew", "--webroot", "-w", e.webroot(), "--quiet", "--non-interactive")
		output, err := cmd.CombinedOutput()
		cancel()

		if err != nil {
			log.Printf("certbot renew failed: %v\n%s", err, tail(string(output), 400))
			continue
		}

		e.mu.Lock()
		warnings := e.ensureCertificates(context.Background(), e.current)
		err = e.renderAndReloadLocked(e.current)
		e.warnings = warnings
		e.mu.Unlock()

		if err != nil {
			log.Printf("nginx reload after renewal failed: %v", err)
		} else {
			log.Printf("certificate renewal check complete")
		}
	}
}

/* -------------------------------------------------------------------------- */
/* API                                                                         */
/* -------------------------------------------------------------------------- */

func (e *Edge) handleHealth(w http.ResponseWriter, r *http.Request) {
	e.mu.Lock()
	revision := e.current.Revision
	nginxOK := e.nginxOK
	e.mu.Unlock()

	writeJSON(w, http.StatusOK, map[string]any{
		"status":   "ok",
		"version":  version,
		"mode":     e.opts.Mode,
		"revision": revision,
		"nginx":    nginxOK,
	})
}

func (e *Edge) handleStatus(w http.ResponseWriter, r *http.Request) {
	e.mu.Lock()
	cfg := e.current
	nginxOK := e.nginxOK
	lastApply := e.lastApply
	warnings := append([]string{}, e.warnings...)
	e.mu.Unlock()

	writeJSON(w, http.StatusOK, map[string]any{
		"version":    version,
		"mode":       describeMode(e.opts.Mode),
		"revision":   cfg.Revision,
		"nginxOk":    nginxOK,
		"lastApply":  lastApply,
		"routes":     len(cfg.HTTPRoutes),
		"streams":    len(cfg.StreamRoutes),
		"certs":      e.certificateStatus(),
		"warnings":   warnings,
		"dataDir":    e.opts.DataDir,
		"certDir":    e.opts.CertDir,
		"httpPort":   e.opts.HTTPPort,
		"httpsPort":  e.opts.HTTPSPort,
	})
}

func (e *Edge) handleConfig(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPut && r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "PUT required"})
		return
	}

	var cfg Config
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<20))
	if err := decoder.Decode(&cfg); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid config payload"})
		return
	}

	result := e.Apply(r.Context(), cfg)
	writeJSON(w, http.StatusOK, result)
}

/* -------------------------------------------------------------------------- */
/* Validation                                                                  */
/* -------------------------------------------------------------------------- */

func validateConfig(cfg Config) error {
	if cfg.Revision < 0 {
		return fmt.Errorf("revision must be positive")
	}

	seen := map[string]bool{}
	for _, route := range cfg.HTTPRoutes {
		domain := strings.ToLower(strings.TrimSpace(route.Domain))
		if domain == "" {
			return fmt.Errorf("route %s has no domain", route.ID)
		}
		if seen[domain] {
			return fmt.Errorf("duplicate domain %s", domain)
		}
		seen[domain] = true
		if err := validateUpstream(route.Upstream); err != nil {
			return fmt.Errorf("%s: %w", domain, err)
		}
		switch route.TLS {
		case "http01", "external", "none":
		default:
			return fmt.Errorf("%s: unsupported tls mode %q", domain, route.TLS)
		}
	}

	ports := map[string]bool{}
	for _, route := range cfg.StreamRoutes {
		if route.PublicPort < 1 || route.PublicPort > 65535 {
			return fmt.Errorf("stream %s: invalid public port", route.ID)
		}
		key := route.Protocol + "/" + strconv.Itoa(route.PublicPort)
		if ports[key] {
			return fmt.Errorf("duplicate stream listener %s", key)
		}
		ports[key] = true
		if err := validateUpstream(route.Upstream); err != nil {
			return fmt.Errorf("stream %s: %w", route.ID, err)
		}
	}

	return nil
}

func validateUpstream(upstream string) error {
	host, port, err := net.SplitHostPort(upstream)
	if err != nil {
		return fmt.Errorf("upstream must be host:port, got %q", upstream)
	}
	if host == "" {
		return fmt.Errorf("upstream host is empty")
	}
	portNumber, err := strconv.Atoi(port)
	if err != nil || portNumber < 1 || portNumber > 65535 {
		return fmt.Errorf("upstream port is invalid")
	}
	return nil
}

func tail(value string, max int) string {
	if len(value) <= max {
		return strings.TrimSpace(value)
	}
	return strings.TrimSpace(value[len(value)-max:])
}
