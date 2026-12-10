import { migrate } from "drizzle-orm/postgres-js/migrator";

import { client, db } from "./index";

await migrate(db, { migrationsFolder: `${import.meta.dir}/migrations` });

await client.end();

console.log("migrations applied");
