# ARYM ATS frontend — Next.js 16 standalone (production image)
# NEXT_PUBLIC_API_BASE_URL defaults to /backend-proxy, so the browser calls the
# frontend itself and Next rewrites forward /backend-proxy/* to the backend.
# Both addresses below are BUILD arguments: `npm run build` writes them into
# the build output, and the standalone server ignores values set at run time.
FROM node:22-slim AS deps

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci || npm install

FROM node:22-slim AS build

WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

ARG NEXT_PUBLIC_API_BASE_URL=/backend-proxy
# where the rewrite forwards to from inside this container (compose service name)
ARG BACKEND_INTERNAL_URL=http://127.0.0.1:8000
ENV NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL \
    BACKEND_INTERNAL_URL=$BACKEND_INTERNAL_URL \
    NEXT_TELEMETRY_DISABLED=1

RUN npm run build

FROM node:22-slim AS run

WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    NEXT_TELEMETRY_DISABLED=1

# `npm run build` already copied .next/static + public into .next/standalone
COPY --from=build /app/.next/standalone ./

EXPOSE 3000

CMD ["node", "server.js"]
