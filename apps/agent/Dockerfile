FROM golang:1.27-alpine AS build

WORKDIR /src
COPY apps/agent/go.mod ./
COPY apps/agent/*.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /out/zdeploy-agent .

FROM alpine:3.22 AS agent

RUN apk add --no-cache ca-certificates docker-cli git

COPY --from=build /out/zdeploy-agent /usr/local/bin/zdeploy-agent

ENTRYPOINT ["zdeploy-agent"]
