# One image runs the website and the backend side by side. Only the website's port is public;
# it passes /api on to the backend over localhost.
FROM node:22-slim AS web
WORKDIR /src
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY web/package.json web/
COPY mobile/package.json mobile/
RUN npm ci -w web -w shared --no-audit --no-fund
COPY shared shared
COPY web web
RUN npm run build -w web

FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
COPY --from=web /usr/local/bin/node /usr/local/bin/node
WORKDIR /app/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY backend ./
COPY --from=web /src/web/.next/standalone /app/site
COPY --from=web /src/web/.next/static /app/site/web/.next/static
COPY --from=web /src/web/public /app/site/web/public
COPY deploy/start.sh /app/start.sh
ENV PATH=/app/backend/.venv/bin:$PATH PYTHONUNBUFFERED=1 NODE_ENV=production PORT=3000
EXPOSE 3000
CMD ["bash", "/app/start.sh"]
