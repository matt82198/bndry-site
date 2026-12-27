FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY astro.config.mjs ./
COPY public ./public
COPY scripts ./scripts
COPY src ./src
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY server ./server
COPY src/scripts/identity.js src/scripts/rules.js src/scripts/composer.js ./src/scripts/
COPY --from=build /app/src/data/ ./src/data/
RUN mkdir /app/data && chown node:node /app/data
USER node
RUN test -w /app/data && command -v setpriv
VOLUME ["/app/data"]
EXPOSE 8080
# A fresh mount hides the image directory. Fix only its root, then run the command as node.
USER root
ENTRYPOINT ["sh", "-c", "chown node:node /app/data && chmod u+rwx /app/data && exec setpriv --reuid=node --regid=node --init-groups \"$@\"", "--"]
CMD ["node", "server/serve.mjs"]
