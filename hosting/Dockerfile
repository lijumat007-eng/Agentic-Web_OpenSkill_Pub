# Used for both services; `node scripts/build.mjs` copies it next to each one's files.
# No npm packages are installed: the code uses only Node.
FROM node:24-slim
WORKDIR /app
COPY . .
USER node
CMD ["node", "server.mjs"]
