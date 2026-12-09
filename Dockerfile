FROM node:24-alpine AS build

WORKDIR /app

COPY package.json package-lock.json .npmrc ./
RUN npm ci

COPY vite.config.js jsconfig.json ./
COPY src ./src
COPY static ./static
RUN npm run build

FROM node:24-alpine AS runtime

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000

COPY package.json package-lock.json .npmrc ./
# The prepare script needs SvelteKit, which is only installed in the build stage.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/build ./build

USER node
EXPOSE 3000
CMD ["node", "build/index.js"]
