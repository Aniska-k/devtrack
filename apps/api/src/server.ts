import app from "./app.js";
import { connectToDatabase } from "./db/connect.js";
import { env } from "./config/env.js";
import mongoose from "mongoose";

async function startServer(): Promise<void> {
  await connectToDatabase();

  const server = app.listen(env.PORT, "127.0.0.1", () => {
    console.log(`DevTrack API listening on http://127.0.0.1:${env.PORT}`);
  });

  const shutdown = (signal: NodeJS.Signals) => {
    console.log(`Received ${signal}; shutting down.`);
    server.close((error) => {
      if (error) {
        console.error("Failed to close the HTTP server cleanly.", error);
        process.exitCode = 1;
      }

      void mongoose.disconnect().catch((disconnectError: unknown) => {
        console.error("Failed to close the MongoDB connection cleanly.", disconnectError);
        process.exitCode = 1;
      });
    });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

void startServer().catch((error: unknown) => {
  console.error("Failed to start the DevTrack API.", error);
  process.exitCode = 1;
});
