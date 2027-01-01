import { closeDB, connectDB, createApp, logger, PORT } from "./app";

async function main() {
  await connectDB();
  const server = createApp().listen(PORT, () => logger.info({ port: PORT }, "SprintSync API started"));
  const stop = () => server.close(async () => { await closeDB(); process.exit(0); });
  process.on("SIGTERM", stop); process.on("SIGINT", stop);
}
main().catch((e) => { logger.fatal(e); process.exit(1); });
