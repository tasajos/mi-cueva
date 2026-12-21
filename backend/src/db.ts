import mysql from 'mysql2/promise';
import { config } from './config';

export const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  connectionLimit: 5,
  charset: 'utf8mb4',
  decimalNumbers: true,
  // Las columnas DATE (p. ej. available_from) llegan como 'AAAA-MM-DD', sin corrimiento de zona horaria
  dateStrings: ['DATE'],
});

export async function q<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const [rows] = await pool.query(sql, params);
  return rows as T[];
}

export async function exec(sql: string, params: any[] = []) {
  const [res] = await pool.query(sql, params);
  return res as mysql.ResultSetHeader;
}
