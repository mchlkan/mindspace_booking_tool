/** Exits with an error if the local app is running (used before db:reset). */
import { localAppIsRunning } from "./db.mts";

if (!process.env.DATABASE_URL && (await localAppIsRunning())) {
  console.error("The app is running (npm run dev). Stop it first (Ctrl+C), then run this again.");
  process.exit(1);
}
