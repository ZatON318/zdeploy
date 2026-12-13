package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func (e *Edge) renderAndReloadLocked(cfg Config) error {
	if err := ensureDir(e.nginxDir()); err != nil {
		return fmt.Errorf("create nginx dir: %w", err)
	}
	if err := ensureDir(e.webroot()); err != nil {
		return fmt.Errorf("create acme webroot: %w", err)
	}

	config, err := e.renderConfig(cfg)
	if err != nil {
		return err
	}

	candidate := filepath.Join(e.nginxDir(), "nginx.conf.candidate")
	if err := os.WriteFile(candidate, []byte(config), 0o644); err != nil {
		return fmt.Errorf("write candidate config: %w", err)
	}

	test := exec.Command(e.opts.NginxBin, "-t", "-c", candidate, "-p", e.nginxPrefix())
	if output, err := test.CombinedOutput(); err != nil {
		return fmt.Errorf("nginx -t failed: %v: %s", err, tail(string(output), 1000))
	}

	if err := os.Rename(candidate, e.nginxConfig()); err != nil {
		return fmt.Errorf("activate nginx config: %w", err)
	}

	reload := exec.Command(e.opts.NginxBin, "-s", "reload", "-c", e.nginxConfig(), "-p", e.nginxPrefix())
	if output, err := reload.CombinedOutput(); err == nil {
		return nil
	} else {
		start := exec.Command(e.opts.NginxBin, "-c", e.nginxConfig(), "-p", e.nginxPrefix())
		startOutput, startErr := start.CombinedOutput()
		if startErr != nil {
			return fmt.Errorf("reload failed (%v: %s); start failed (%v: %s)",
				err, tail(string(output), 400), startErr, tail(string(startOutput), 400))
		}
		return nil
	}
}

func (e *Edge) renderConfig(cfg Config) (string, error) {
	var builder strings.Builder

	builder.WriteString("worker_processes auto;\n")
	builder.WriteString(fmt.Sprintf("pid %s;\n", filepath.Join(e.nginxDir(), "nginx.pid")))
	builder.WriteString(fmt.Sprintf("error_log %s warn;\n", filepath.Join(e.nginxDir(), "error.log")))
	builder.WriteString("events { worker_connections 1024; }\n")
	builder.WriteString("http {\n")
	builder.WriteString("  default_type application/octet-stream;\n")
	builder.WriteString("  server_tokens off;\n")
	builder.WriteString("  client_max_body_size 100m;\n")
	builder.WriteString(fmt.Sprintf("  access_log %s;\n", filepath.Join(e.nginxDir(), "access.log")))
	if mimeTypes := "/etc/nginx/mime.types"; fileExists(mimeTypes) {
		builder.WriteString("  include " + mimeTypes + ";\n")
	}
	builder.WriteString("  map $http_upgrade $connection_upgrade { default upgrade; '' close; }\n")

	// Catch-all: ACME challenges only, everything else is dropped. This makes
	// sure the edge never answers for a domain it was not configured for.
	builder.WriteString("  server {\n")
	builder.WriteString(fmt.Sprintf("    listen %s default_server;\n", e.httpListen()))
	builder.WriteString("    server_name _;\n")
	builder.WriteString(fmt.Sprintf("    location /.well-known/acme-challenge/ { root %s; }\n", e.webroot()))
	builder.WriteString("    location / { return 444; }\n")
	builder.WriteString("  }\n")

	for _, route := range cfg.HTTPRoutes {
		e.writeRoute(&builder, route)
	}

	builder.WriteString("}\n")

	if len(cfg.StreamRoutes) > 0 && e.supportsStream() {
		builder.WriteString("stream {\n")
		for _, route := range cfg.StreamRoutes {
			protocol := "tcp"
			if route.Protocol == "udp" {
				protocol = "udp"
			}
			builder.WriteString("  server {\n")
			builder.WriteString(fmt.Sprintf("    listen %d %s;\n", route.PublicPort, protocol))
			builder.WriteString(fmt.Sprintf("    proxy_pass %s;\n", route.Upstream))
			builder.WriteString("  }\n")
		}
		builder.WriteString("}\n")
	}

	return builder.String(), nil
}

func (e *Edge) writeRoute(builder *strings.Builder, route HTTPRoute) {
	behindProxy := e.opts.Mode == "behind-proxy"
	hasCert := e.certExists(route.Domain)
	serveTLS := !behindProxy && route.TLS != "none" && hasCert

	// Plain HTTP: redirect only when the certificate exists; otherwise keep
	// the app reachable while the certificate is being issued.
	builder.WriteString("  server {\n")
	builder.WriteString(fmt.Sprintf("    listen %s;\n", e.httpListen()))
	builder.WriteString(fmt.Sprintf("    server_name %s;\n", route.Domain))
	builder.WriteString(fmt.Sprintf("    location /.well-known/acme-challenge/ { root %s; }\n", e.webroot()))

	if serveTLS && route.RedirectToHTTPS {
		builder.WriteString("    location / { return 301 https://$host$request_uri; }\n")
	} else {
		e.writeProxyLocation(builder, route.Upstream, "http")
	}
	builder.WriteString("  }\n")

	if !serveTLS {
		return
	}

	builder.WriteString("  server {\n")
	builder.WriteString(fmt.Sprintf("    listen %d ssl http2;\n", e.opts.HTTPSPort))
	builder.WriteString(fmt.Sprintf("    server_name %s;\n", route.Domain))
	builder.WriteString(fmt.Sprintf("    ssl_certificate %s;\n", e.certPath(route.Domain)))
	builder.WriteString(fmt.Sprintf("    ssl_certificate_key %s;\n", e.keyPath(route.Domain)))
	builder.WriteString("    ssl_protocols TLSv1.2 TLSv1.3;\n")
	builder.WriteString("    ssl_session_cache shared:ZDeployTLS:10m;\n")
	builder.WriteString("    ssl_session_timeout 1h;\n")
	e.writeProxyLocation(builder, route.Upstream, "https")
	builder.WriteString("  }\n")
}

func (e *Edge) writeProxyLocation(builder *strings.Builder, upstream, scheme string) {
	builder.WriteString("    location / {\n")
	builder.WriteString(fmt.Sprintf("      proxy_pass http://%s;\n", upstream))
	builder.WriteString("      proxy_http_version 1.1;\n")
	builder.WriteString("      proxy_set_header Host $host;\n")
	builder.WriteString("      proxy_set_header X-Real-IP $remote_addr;\n")
	builder.WriteString("      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n")
	builder.WriteString(fmt.Sprintf("      proxy_set_header X-Forwarded-Proto %s;\n", scheme))
	builder.WriteString("      proxy_set_header Upgrade $http_upgrade;\n")
	builder.WriteString("      proxy_set_header Connection $connection_upgrade;\n")
	builder.WriteString("      proxy_read_timeout 3600s;\n")
	builder.WriteString("      proxy_send_timeout 3600s;\n")
	builder.WriteString("    }\n")
}

func (e *Edge) httpListen() string {
	if e.opts.HTTPBind == "" || e.opts.HTTPBind == "0.0.0.0" {
		return fmt.Sprintf("%d", e.opts.HTTPPort)
	}
	return fmt.Sprintf("%s:%d", e.opts.HTTPBind, e.opts.HTTPPort)
}

func (e *Edge) supportsStream() bool {
	output, err := exec.Command(e.opts.NginxBin, "-V").CombinedOutput()
	if err != nil {
		return false
	}
	return strings.Contains(string(output), "--with-stream")
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}
