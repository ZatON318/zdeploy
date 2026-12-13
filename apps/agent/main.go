package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"runtime"
	"strings"
	"syscall"
	"time"
)

var version = "0.1.0"

const protocolVersion = 1

func main() {
	var (
		addr        string
		token       string
		showVersion bool
	)

	flag.StringVar(&addr, "addr", "127.0.0.1:7717", "listen address (use the WireGuard IP or 0.0.0.0 on nodes)")
	flag.StringVar(&token, "token", os.Getenv("ZDEPLOY_TOKEN"), "bearer token issued by the core")
	flag.BoolVar(&showVersion, "version", false, "print the agent version and exit")
	flag.Parse()

	if showVersion {
		fmt.Printf("zdeploy-agent %s\n", version)
		return
	}

	if token == "" {
		log.Fatal("token is required: pass --token or set ZDEPLOY_TOKEN")
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/v1/health", withAuth(token, handleHealth))
	mux.HandleFunc("/v1/deploy", withAuth(token, handleDeploy))
	mux.HandleFunc("/v1/teardown", withAuth(token, handleTeardown))
	mux.HandleFunc("/v1/containers", withAuth(token, handleContainers))

	server := &http.Server{
		Addr:              addr,
		Handler:           logRequests(mux),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("zdeploy-agent %s listening on %s", version, addr)
		if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server failed: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop

	log.Printf("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = server.Shutdown(shutdownCtx)
}

func withAuth(token string, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		provided := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if subtle.ConstantTimeCompare([]byte(provided), []byte(token)) != 1 {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		next(w, r)
	}
}

func logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		log.Printf("%s %s (%s)", r.Method, r.URL.Path, time.Since(start).Round(time.Millisecond))
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

type healthResponse struct {
	Status   string `json:"status"`
	Version  string `json:"version"`
	Protocol int    `json:"protocol"`
	OS       string `json:"os"`
	Arch     string `json:"arch"`
	Docker   string `json:"docker"`
	Error    string `json:"error,omitempty"`
}

func handleHealth(w http.ResponseWriter, r *http.Request) {
	dockerVersion, err := dockerServerVersion(r.Context())
	response := healthResponse{
		Status:   "ok",
		Version:  version,
		Protocol: protocolVersion,
		OS:       runtime.GOOS,
		Arch:     runtime.GOARCH,
		Docker:   dockerVersion,
	}

	if err != nil {
		response.Status = "degraded"
		response.Error = err.Error()
	}

	writeJSON(w, http.StatusOK, response)
}
