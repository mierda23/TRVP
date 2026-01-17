import mysql from "mysql2/promise";

export const CAPACITY = { A: 10, B: 20, C: 30 };
export const VEHICLE_TYPE_TO_CAPACITY = {
  "фургон": CAPACITY.A,
  "грузовик": CAPACITY.B,
  "фура": CAPACITY.C
};

export async function createPool() {
  const pool = mysql.createPool({
    host: process.env.MYSQL_HOST || "localhost",
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || "root",
    password: process.env.MYSQL_PASSWORD || "",
    database: process.env.MYSQL_DB || "trvp006",
    waitForConnections: true,
    connectionLimit: 10,
    namedPlaceholders: true
  });
  return pool;
}

export async function getTripInfo(pool, tripId) {
  const [rows] = await pool.query(
    `
    SELECT t.id, t.destination_id, d.name AS destination_name,
           t.vehicle_id, v.name AS vehicle_name, v.type AS vehicle_type,
           t.created_at
    FROM trips t
    JOIN destinations d ON d.id = t.destination_id
    JOIN vehicles v ON v.id = t.vehicle_id
    WHERE t.id = ?
    `,
    [tripId]
  );
  return rows[0] || null;
}

export async function getVehicleCapacity(pool, vehicleId) {
  const [rows] = await pool.query(`SELECT type FROM vehicles WHERE id = ?`, [vehicleId]);
  if (!rows[0]) return null;
  return VEHICLE_TYPE_TO_CAPACITY[rows[0].type] ?? null;
}

export async function getTripUsedCells(pool, tripId) {
  const [rows] = await pool.query(
    `SELECT COALESCE(SUM(size_cells),0) AS used FROM cargos WHERE trip_id = ?`,
    [tripId]
  );
  return Number(rows[0]?.used ?? 0);
}
