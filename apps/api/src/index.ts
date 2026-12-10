import { app } from "./app";
import { failInterruptedIngestions } from "./documents/ingest";

const port = Number(process.env.PORT ?? 7860);

await failInterruptedIngestions();

app.listen(port, () => {
  console.log(`api listening on :${port}`);
});
