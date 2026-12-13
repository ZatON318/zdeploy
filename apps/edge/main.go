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
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

var version = "0.2.0"

type Options struct {
	DataDir    string
	Mode       string
	APIAddr    string
	Token      string
	NginxBin   string
	CertbotBin string
	CertDir    string
	ACMEEmail  string
	HTTPBind   string
	HTTPPort   int
	HTTPSPort  int
}

func main() {
	var opts Options

	flag.StringVar(&opts.DataDir, "data-dir", "/var/lib/zdeploy-edge", "state, nginx config and logs")
	flag.StringVar(&opts.Mode, "mode", "dedicated", "dedicated or behind-proxy")
	flag.StringVar(&opts.APIAddr, "api-addr", "0.0.0.0:8443", "edge API listen address")
	flag.StringVar(&opts.Token, "token", os.Getenv("ZDEPLOY_EDGE_TOKEN"), "bearer token issued by the core")
	flag.StringVar(&opts.NginxBin, "nginx-bin", "nginx", "nginx binary")
	flag.StringVar(&opts.CertbotBin, "certbot-bin", "certbot", "certbot binary")
	flag.StringVar(&opts.CertDir, "cert-dir", "/etc/letsencrypt", "certbot state directory")
	flag.StringVar(&opts.ACMEEmail, "acme-email", os.Getenv("ZDEPLOY_EDGE_EMAIL"), "fallback ACME account email")
	flag.StringVar(&opts.HTTPBind, "http-bind", os.Getenv("ZDEPLOY_EDGE_HTTP_BIND"), "HTTP bind address (default: 127.0.0.1 for behind-proxy, all interfaces for dedicated)")
	flag.IntVar(&opts.HTTPPort, "http-port", 0, "public HTTP port (default 80, or 8080 in behind-proxy mode)")
	flag.IntVar(&opts.HTTPSPort, "https-port", 443, "public HTTPS port")
	flag.Parse()

	if opts.Token == "" {
		log.Fatal("token is required: pass --token or set ZDEPLOY_EDGE_TOKEN")
	}
	if opts.Mode != "dedicated" && opts.Mode != "behind-proxy" {
		log.Fatalf("unsupported mode %q (use dedicated or behind-proxy)", opts.Mode)
	}
	if opts.HTTPPort == 0 {
		if opts.Mode == "behind-proxy" {
			opts.HTTPPort = 8080
		} else {
			opts.HTTPPort = 80
		}
	}
	if opts.HTTPBind == "" {
		if opts.Mode == "behind-proxy" {
			opts.HTTPBind = "127.0.0.1"
		} else {
			opts.HTTPBind = "0.0.0.0"
		}
	}

	edge := NewEdge(opts)
	if err := edge.LoadState(); err != nil {
		log.Printf("could not load previous state: %v", err)
	}
	if err := edge.StartNginx(); err != nil {
		log.Printf("initial nginx start failed: %v", err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/v1/health", withAuth(opts.Token, edge.handleHealth))
	mux.HandleFunc("/v1/status", withAuth(opts.Token, edge.handleStatus))
	mux.HandleFunc("/v1/config", withAuth(opts.Token, edge.handleConfig))

	server := &http.Server{
		Addr:              opts.APIAddr,
		Handler:           logRequests(mux),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("zdeploy-edge %s listening on %s (%s mode, http :%d)", version, opts.APIAddr, opts.Mode, opts.HTTPPort)
		if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("api server failed: %v", err)
		}
	}()

	go edge.RenewLoop()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop

	log.Printf("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = server.Shutdown(shutdownCtx)
	edge.StopNginx()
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

func ensureDir(path string) error {
	return os.MkdirAll(filepath.Clean(path), 0o755)
}

func readTail(path string, max int) string {
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	if len(data) > max {
		data = data[len(data)-max:]
	}
	return strings.TrimSpace(string(data))
}

func now() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func mustAbs(path string) string {
	abs, err := filepath.Abs(path)
	if err != nil {
		return path
	}
	return abs
}

func describeMode(mode string) string {
	if mode == "behind-proxy" {
		return "behind existing proxy (TLS external)"
	}
	return "dedicated (nginx owns 80/443 and ACME)"
}

func formatPort(port int) string {
	return fmt.Sprintf("%d", port)
}
