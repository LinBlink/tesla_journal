FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --system --uid 10001 dashboard
COPY app.py labels.json labels.en.json ./
COPY collector.py telemetry.py geocode.py assistant.py fleet_store.py fleet_catalog.py independent.sql migrate.py test_collector.py ./
COPY static ./static
USER dashboard
EXPOSE 8080
CMD ["python", "app.py"]
