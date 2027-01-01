# Coolify uses the repository root as build context.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund
COPY tsconfig.json ./
COPY src/flow/ src/flow/
COPY src/work/crew/flowy.tsx src/work/crew/flowy.css src/work/crew/
COPY src/library/cards.json src/library/search.ts src/library/
COPY src/docs/markdown.ts src/docs/
COPY public/ public/
COPY website/ website/
RUN npm run build:site

FROM nginx:stable-alpine
RUN rm -rf /usr/share/nginx/html/*
COPY website/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=755 website/github-stars.sh /docker-entrypoint.d/40-github-stars.sh
COPY --from=build /app/website/.ssr/redirects.conf /etc/nginx/hyperflow/redirects.conf
COPY --from=build /app/website/.ssr/policy.conf /etc/nginx/hyperflow/policy.conf
COPY --from=build /app/website/dist/ /usr/share/nginx/html/
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD wget -q --spider http://127.0.0.1:3000/api/status || exit 1
