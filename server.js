import express from "express";
import cors from "cors";
import { v4 as uuidv4 } from "uuid";
import {
  createPool,
  getTripInfo,
  getVehicleCapacity,
  getTripUsedCells
} from "./db.js";

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static("public"));

const pool = await createPool();

function apiError(res, status, message, details) {
  return res.status(status).json({ error: message, details });
}

/** dictionaries */
app.get("/api/destinations", async (req, res) => {
  const [rows] = await pool.query(`SELECT id, name FROM destinations ORDER BY name`);
  res.json(rows);
});

app.get("/api/vehicles", async (req, res) => {
  const [rows] = await pool.query(`SELECT id, name, type FROM vehicles ORDER BY name`);
  res.json(rows);
});

/** trips */
app.get("/api/trips", async (req, res) => {
  const [trips] = await pool.query(`
    SELECT t.id, t.destination_id, d.name AS destination_name,
           t.vehicle_id, v.name AS vehicle_name, v.type AS vehicle_type,
           t.created_at
    FROM trips t
    JOIN destinations d ON d.id = t.destination_id
    JOIN vehicles v ON v.id = t.vehicle_id
    ORDER BY t.created_at DESC
  `);

  // добавить used/cap/free
  const out = [];
  for (const t of trips) {
    const cap = await getVehicleCapacity(pool, t.vehicle_id);
    const used = await getTripUsedCells(pool, t.id);
    out.push({
      ...t,
      capacity_cells: cap,
      used_cells: used,
      free_cells: cap - used
    });
  }

  res.json(out);
});

app.post("/api/trips", async (req, res) => {
  const { destination_id, vehicle_id } = req.body || {};
  if (!destination_id || !vehicle_id) {
    return apiError(res, 400, "destination_id и vehicle_id обязательны");
  }

  const [[dest]] = await pool.query(`SELECT id FROM destinations WHERE id = ?`, [destination_id]);
  const [[veh]] = await pool.query(`SELECT id FROM vehicles WHERE id = ?`, [vehicle_id]);
  if (!dest) return apiError(res, 400, "Неизвестный пункт назначения");
  if (!veh) return apiError(res, 400, "Неизвестный автомобиль");

  const id = uuidv4();
  await pool.query(`INSERT INTO trips (id, destination_id, vehicle_id) VALUES (?, ?, ?)`, [
    id,
    destination_id,
    vehicle_id
  ]);

  res.status(201).json(await getTripInfo(pool, id));
});

app.put("/api/trips/:id", async (req, res) => {
  const id = req.params.id;
  const { destination_id, vehicle_id } = req.body || {};

  const trip = await getTripInfo(pool, id);
  if (!trip) return apiError(res, 404, "Рейс не найден");

  if (!destination_id || !vehicle_id) {
    return apiError(res, 400, "destination_id и vehicle_id обязательны");
  }

  const [[dest]] = await pool.query(`SELECT id FROM destinations WHERE id = ?`, [destination_id]);
  const [[veh]] = await pool.query(`SELECT id FROM vehicles WHERE id = ?`, [vehicle_id]);
  if (!dest) return apiError(res, 400, "Неизвестный пункт назначения");
  if (!veh) return apiError(res, 400, "Неизвестный автомобиль");

  // проверка при смене авто: текущий груз должен влезать
  const used = await getTripUsedCells(pool, id);
  const cap = await getVehicleCapacity(pool, vehicle_id);
  if (cap == null) return apiError(res, 400, "Не найден capacity для автомобиля");
  if (used > cap) {
    return apiError(res, 409, "Нельзя сменить автомобиль: текущий груз не помещается", {
      used_cells: used,
      new_capacity_cells: cap
    });
  }

  await pool.query(`UPDATE trips SET destination_id = ?, vehicle_id = ? WHERE id = ?`, [
    destination_id,
    vehicle_id,
    id
  ]);

  res.json(await getTripInfo(pool, id));
});

app.delete("/api/trips/:id", async (req, res) => {
  const id = req.params.id;
  const trip = await getTripInfo(pool, id);
  if (!trip) return apiError(res, 404, "Рейс не найден");

  await pool.query(`DELETE FROM trips WHERE id = ?`, [id]);
  res.json({ ok: true });
});

/** cargos within trip */
app.get("/api/trips/:tripId/cargos", async (req, res) => {
  const tripId = req.params.tripId;
  const trip = await getTripInfo(pool, tripId);
  if (!trip) return apiError(res, 404, "Рейс не найден");

  const [rows] = await pool.query(
    `
    SELECT id, trip_id, name, size_cells, created_at
    FROM cargos
    WHERE trip_id = ?
    ORDER BY created_at DESC
    `,
    [tripId]
  );

  res.json(rows);
});

app.post("/api/trips/:tripId/cargos", async (req, res) => {
  const tripId = req.params.tripId;
  const { name, size_cells } = req.body || {};

  if (!name || typeof name !== "string") return apiError(res, 400, "name обязателен");
  const size = Number(size_cells);
  if (!Number.isInteger(size) || size <= 0) return apiError(res, 400, "size_cells должен быть целым > 0");

  const trip = await getTripInfo(pool, tripId);
  if (!trip) return apiError(res, 404, "Рейс не найден");

  const cap = await getVehicleCapacity(pool, trip.vehicle_id);
  const used = await getTripUsedCells(pool, tripId);

  if (used + size > cap) {
    return apiError(res, 409, "Превышена грузоподъёмность автомобиля", {
      capacity_cells: cap,
      used_cells: used,
      attempted_add: size
    });
  }

  const id = uuidv4();
  await pool.query(`INSERT INTO cargos (id, trip_id, name, size_cells) VALUES (?, ?, ?, ?)`, [
    id,
    tripId,
    name.trim(),
    size
  ]);

  const [[created]] = await pool.query(`SELECT * FROM cargos WHERE id = ?`, [id]);
  res.status(201).json(created);
});

app.put("/api/cargos/:cargoId", async (req, res) => {
  const cargoId = req.params.cargoId;
  const { name, size_cells } = req.body || {};

  const [[cargo]] = await pool.query(`SELECT * FROM cargos WHERE id = ?`, [cargoId]);
  if (!cargo) return apiError(res, 404, "Груз не найден");

  if (!name || typeof name !== "string") return apiError(res, 400, "name обязателен");
  const size = Number(size_cells);
  if (!Number.isInteger(size) || size <= 0) return apiError(res, 400, "size_cells должен быть целым > 0");

  const trip = await getTripInfo(pool, cargo.trip_id);
  if (!trip) return apiError(res, 404, "Рейс (владельца груза) не найден");

  const cap = await getVehicleCapacity(pool, trip.vehicle_id);
  const used = await getTripUsedCells(pool, cargo.trip_id);
  const usedWithoutThis = used - Number(cargo.size_cells);

  if (usedWithoutThis + size > cap) {
    return apiError(res, 409, "Превышена грузоподъёмность автомобиля", {
      capacity_cells: cap,
      used_cells: usedWithoutThis,
      attempted_set: size
    });
  }

  await pool.query(`UPDATE cargos SET name = ?, size_cells = ? WHERE id = ?`, [
    name.trim(),
    size,
    cargoId
  ]);

  const [[updated]] = await pool.query(`SELECT * FROM cargos WHERE id = ?`, [cargoId]);
  res.json(updated);
});

app.delete("/api/cargos/:cargoId", async (req, res) => {
  const cargoId = req.params.cargoId;
  const [[cargo]] = await pool.query(`SELECT id FROM cargos WHERE id = ?`, [cargoId]);
  if (!cargo) return apiError(res, 404, "Груз не найден");

  await pool.query(`DELETE FROM cargos WHERE id = ?`, [cargoId]);
  res.json({ ok: true });
});

/** transfer cargo */
app.post("/api/cargos/:cargoId/transfer", async (req, res) => {
  const cargoId = req.params.cargoId;
  const { target_trip_id } = req.body || {};
  if (!target_trip_id) return apiError(res, 400, "target_trip_id обязателен");

  const [[cargo]] = await pool.query(`SELECT * FROM cargos WHERE id = ?`, [cargoId]);
  if (!cargo) return apiError(res, 404, "Груз не найден");

  const fromTrip = await getTripInfo(pool, cargo.trip_id);
  const toTrip = await getTripInfo(pool, target_trip_id);

  if (!fromTrip) return apiError(res, 404, "Исходный рейс не найден");
  if (!toTrip) return apiError(res, 404, "Целевой рейс не найден");

  if (fromTrip.destination_id !== toTrip.destination_id) {
    return apiError(res, 409, "Нельзя перенести груз: пункт назначения не совпадает", {
      from_destination: fromTrip.destination_name,
      to_destination: toTrip.destination_name
    });
  }

  const cap = await getVehicleCapacity(pool, toTrip.vehicle_id);
  const used = await getTripUsedCells(pool, toTrip.id);

  if (used + Number(cargo.size_cells) > cap) {
    return apiError(res, 409, "Нельзя перенести груз: целевой автомобиль переполнен", {
      target_capacity_cells: cap,
      target_used_cells: used,
      cargo_size_cells: Number(cargo.size_cells)
    });
  }

  await pool.query(`UPDATE cargos SET trip_id = ? WHERE id = ?`, [toTrip.id, cargoId]);
  res.json({ ok: true, cargo_id: cargoId, from_trip_id: fromTrip.id, to_trip_id: toTrip.id });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server started: http://localhost:${PORT}`));
