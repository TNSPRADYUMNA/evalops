FROM node:24-bookworm-slim AS frontend
WORKDIR /build
RUN npm install -g pnpm@11.25.0
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY web/ .
RUN pnpm run build

FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY evalops/ evalops/
COPY data/ data/
COPY --from=frontend /build/dist web/dist
RUN useradd --create-home evalops && mkdir runtime && chown -R evalops:evalops /app
USER evalops
ENV EVALOPS_RUNTIME=/app/runtime
EXPOSE 8075
CMD ["python", "-m", "uvicorn", "evalops.api:app", "--host", "0.0.0.0", "--port", "8075", "--workers", "1"]
