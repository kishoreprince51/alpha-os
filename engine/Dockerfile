# Project Alpha engine — FastAPI transport
FROM python:3.12-slim
WORKDIR /engine
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
ENV ENGINE_BIND=0.0.0.0:8810
EXPOSE 8810
CMD ["sh", "-c", "uvicorn api:app --host 0.0.0.0 --port 8810"]
