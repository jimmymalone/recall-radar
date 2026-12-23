# Minimal image: no npm dependencies are needed at runtime.
FROM node:20-alpine
WORKDIR /app
COPY package.json config.js ./
COPY src ./src
COPY public ./public
COPY data/sample ./data/sample
ENV NODE_ENV=production PORT=8787
EXPOSE 8787
USER node
CMD ["node", "src/server.js"]
