# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim

WORKDIR /app

# Install Vietnamese/CJK & Emoji fonts for @napi-rs/canvas + runtime tools
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    fontconfig \
    fonts-noto-cjk \
    fonts-noto-color-emoji \
    tini \
  && fc-cache -f \
  && rm -rf /var/lib/apt/lists/*

# Non-root user matching host UID/GID 1001
RUN groupadd --gid 1001 botuser \
  && useradd --uid 1001 --gid 1001 --no-create-home --shell /usr/sbin/nologin botuser

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --chown=1001:1001 . .

RUN mkdir -p /app/tmp && chown -R 1001:1001 /app/tmp /app/node_modules

USER 1001:1001

ENV NODE_ENV=production
ENV PORT=3005

EXPOSE 3005

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--max-old-space-size=768", "index.js"]
