FROM node:22-slim
# ffmpeg finds the camera cuts and reads videos people record or upload themselves;
# Tesseract reads on-screen text. The phone streams social posts, so no downloader (yt-dlp) is needed.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg tesseract-ocr tesseract-ocr-eng ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
ENV NODE_ENV=production PORT=8787 DATA_DIR=/data
VOLUME /data
EXPOSE 8787
# Starts as root only to hand the data volume to the unprivileged "node" user, then runs as that user.
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "node_modules/.bin/tsx", "src/index.ts"]
