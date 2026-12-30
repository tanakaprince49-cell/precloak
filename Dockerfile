# Precloak MCP connector — production image.
#
# Only the three runtime dependencies are installed (no React/Vite toolchain), so
# the image stays small and the attack surface stays boring.
#
#   docker build -t precloak-mcp .
#   docker run -p 8787:8787 -e PRECLOAK_MCP_TOKEN=$(openssl rand -hex 32) precloak-mcp

FROM node:20-slim

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787

COPY package.json ./
RUN npm install --no-save --no-audit --no-fund \
      express@^4.21.2 \
      dotenv@^17.2.3 \
      tsx@^4.21.0

COPY mcp ./mcp
COPY src/lib ./src/lib
COPY tsconfig.json ./

# Run as the unprivileged user that ships with the Node image.
USER node

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "mcp/server.ts"]
