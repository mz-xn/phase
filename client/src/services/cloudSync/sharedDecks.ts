import { getSupabaseClient } from "./supabaseClient";

/**
 * Family deck sharing (phase.rs fork addition — not upstream). A pool of decks,
 * stored in the `shared_decks` table, that any signed-in account can browse and
 * copy into its own library. Separate from the private per-user cloud-sync
 * backup: this is deliberately readable by every authenticated user (the
 * deployment locks signups off, so "every authenticated user" is the family).
 *
 * `payload` round-trips as the raw serialized parsed deck — byte-for-byte the
 * value the client stores under its `phase-deck:<name>` localStorage key — so a
 * copy is a straight write back to localStorage with no re-parsing.
 */
const SHARED_TABLE = "shared_decks";

export interface SharedDeck {
  readonly id: string;
  readonly name: string;
  readonly ownerId: string;
  readonly ownerLabel: string;
  /** Serialized parsed deck, ready to drop into a `phase-deck:<name>` entry. */
  readonly payload: string;
  readonly updatedAt: string;
}

interface SharedDeckRow {
  id: string;
  name: string;
  owner_id: string;
  owner_label: string;
  payload: unknown;
  updated_at: string;
}

/** The whole family pool visible to the signed-in account (RLS), newest first. */
export async function listSharedDecks(): Promise<SharedDeck[]> {
  const { data, error } = await getSupabaseClient()
    .from(SHARED_TABLE)
    .select("id, name, owner_id, owner_label, payload, updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as SharedDeckRow[]).map((r) => ({
    id: r.id,
    name: r.name,
    ownerId: r.owner_id,
    ownerLabel: r.owner_label,
    payload: JSON.stringify(r.payload),
    updatedAt: r.updated_at,
  }));
}

/**
 * Publish (or re-publish) one of the caller's decks to the family pool.
 * Re-sharing the same name updates the existing row rather than duplicating it
 * (unique owner_id + name). `ownerId`/`ownerLabel` come from the caller's
 * SyncIdentity; RLS's with-check still pins the row to `auth.uid()`.
 */
export async function shareDeck(args: {
  ownerId: string;
  ownerLabel: string;
  name: string;
  /** The raw `phase-deck:<name>` localStorage value (a serialized parsed deck). */
  payload: string;
}): Promise<void> {
  const { error } = await getSupabaseClient()
    .from(SHARED_TABLE)
    .upsert(
      {
        owner_id: args.ownerId,
        owner_label: args.ownerLabel,
        name: args.name,
        payload: JSON.parse(args.payload) as unknown,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "owner_id,name" },
    );
  if (error) throw error;
}

/** Remove one of the caller's shared decks (RLS restricts deletes to own rows). */
export async function unshareDeck(id: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from(SHARED_TABLE)
    .delete()
    .eq("id", id);
  if (error) throw error;
}
