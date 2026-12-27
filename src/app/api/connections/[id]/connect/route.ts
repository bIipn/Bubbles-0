import { connect, disconnect, listConnections, signInPage } from "@/server/connections";
import { route } from "@/server/http";

/** Connects now. When the service needs a sign-in, says which page to open. */
export const POST = route(async (_req, { id }) => {
  await disconnect(id!);
  await connect(id!);
  return { connections: listConnections(), signIn: signInPage(id!) };
});
