# Build context is the repo root, like the other services.
FROM oven/bun:1.3.14-alpine
WORKDIR /app
COPY services/intake-gateway/src services/intake-gateway/src
# The commit this image was built from.
ARG GIT_SHA=unknown
RUN printf '{"commit":"%s"}\n' "$GIT_SHA" > /app/build-info.json
USER bun
ENV PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/healthz >/dev/null || exit 1
CMD ["bun", "services/intake-gateway/src/server.ts"]
