import { app } from "./app";

const port = Number(process.env.PORT ?? 7860);

app.listen(port, () => {
  console.log(`api listening on :${port}`);
});
