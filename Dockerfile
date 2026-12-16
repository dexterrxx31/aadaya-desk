FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json server.mjs workflow.mjs assist.mjs ./
COPY public ./public
ENV PORT=3000
ENV DB_PATH=/data/desk.sqlite
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
