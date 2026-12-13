FROM golang:1.27-alpine AS build

WORKDIR /src
COPY apps/edge/go.mod ./
COPY apps/edge/*.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /out/zdeploy-edge .

FROM nginx:alpine AS edge

RUN apk add --no-cache ca-certificates certbot

COPY --from=build /out/zdeploy-edge /usr/local/bin/zdeploy-edge

EXPOSE 80 443 8443

ENTRYPOINT ["zdeploy-edge"]
