FROM node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
LABEL org.opencontainers.image.title="Leído" \
      org.opencontainers.image.source="https://github.com/pablosalme/leido-app" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="0.1.0-beta.1"
WORKDIR /app
COPY package.json LICENSE ./
COPY src ./src
COPY public ./public
COPY assets/demo/covers ./assets/demo/covers
ENV NODE_ENV=production LEIDO_DATA_DIR=/data LEIDO_PORT=8787 LEIDO_CONTAINER=1
RUN mkdir -m 700 /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --start-period=10s --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+(process.env.LEIDO_PORT||8787)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["node", "src/cli.ts"]
CMD ["serve"]
