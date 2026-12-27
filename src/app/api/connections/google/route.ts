import { listConnections, setUpGoogle } from "@/server/connections";
import { body, route } from "@/server/http";

interface Input {
  /** The file Google offers to download, or its two values. Left out when they're already saved. */
  json: string;
  clientId: string;
  clientSecret: string;
  products: string[];
  access: "look" | "change";
}

export const POST = route(async (req) => {
  const { products, access, ...key } = await body<Input>(req);
  const signIn = await setUpGoogle({ ...key, products: Array.isArray(products) ? products.map(String) : [], access: access === "look" ? "look" : "change" });
  return { connections: listConnections(), signIn };
});
