# One image per Instance (ADR 0002): the Go binary embeds the built SPA.

FROM node:26-alpine AS web
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY api /src/api
COPY frontend ./
RUN npm run build

FROM golang:1.27-alpine AS build
WORKDIR /src/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend ./
COPY --from=web /src/frontend/dist ./internal/platform/web/dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api

FROM alpine:3
RUN addgroup -S erp && adduser -S -G erp erp
COPY --from=build /out/api /app/api
USER erp
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz > /dev/null || exit 1
ENTRYPOINT ["/app/api"]
CMD ["serve"]
