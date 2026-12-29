FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --system --uid 10001 dashboard
COPY app.py comfort.py handheld_api.py dingdong_traffic.py drive_naming.py labels.json labels.en.json ./
COPY journal_energy.py journal_routes.py journal_health.py journal_life.py journal_insights.py ./
COPY collector.py telemetry.py geocode.py assistant.py vehicle_todos.py fleet_store.py fleet_catalog.py vehicle_control.py automation_engine.py independent.sql migrate.py repair_charge_overlap.py test_collector.py ./
COPY static ./static
USER dashboard
EXPOSE 8080
CMD ["python", "app.py"]
