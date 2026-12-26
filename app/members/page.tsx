"use client";
// The club roster: who else flies here, how to reach them, and who runs the
// place. A row is one tap target that opens the member: how to reach them, and
// for an admin their roles, the admin flag and Remove (a soft delete: the
// person's flights and statement lines stay, they stop signing in and being
// billed — see DELETE /api/members/[id]). Those three used to be buttons on
// every row, which left a phone no room for the names.
//
// Pilot paperwork (medical, flight review, total time) is deliberately absent:
// that's the member's own business and lives on /profile.
import { useCallback, useEffect, useState } from "react";
import Badge from "@/components/common/Badge";
import Button from "@/components/common/Button";
import ConfirmModal from "@/components/common/ConfirmModal";
import LoadingDots from "@/components/common/LoadingDots";
import Modal from "@/components/common/Modal";
import { usePageLoading } from "@/components/LoadingProvider";
import { useMe } from "@/components/MeProvider";
import { sendJson } from "@/lib/api";
import { fetchRemembered, recall } from "@/lib/pageCache";
import { formatFullDate } from "@/lib/dates";
import {
  POSITION_BLURBS,
  POSITION_LABELS,
  POSITIONS,
  type Position,
} from "@/lib/positions";
import type { ApiMember } from "@/lib/types";

export default function MembersPage() {
  const { me, refreshMe } = useMe();
  const [members, setMembers] = useState<ApiMember[] | null>(() => recall("members"));
  // Id of the member whose role is mid-flight, so only that row's button
  // shows a spinner.
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The member whose window is open, by id so it always shows the row as the
  // latest load has it.
  const [openId, setOpenId] = useState<string | null>(null);
  // The member an admin is about to remove, while the confirmation is open.
  const [removing, setRemoving] = useState<ApiMember | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  usePageLoading(members === null);

  const load = useCallback(async () => {
    setMembers(await fetchRemembered<ApiMember>("members", "/api/members"));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function saveRoles(
    member: ApiMember,
    roles: { positions: Position[]; clubMember: boolean }
  ) {
    setError(null);
    setBusyId(member.id);
    // Both in one PATCH: they're edited on one screen and saved with one
    // button, so a half-applied save (offices took, membership didn't) is a
    // state the admin has no way to notice.
    const result = await sendJson<ApiMember>(
      `/api/members/${member.id}`,
      "PATCH",
      roles
    );
    setBusyId(null);
    if (!result.ok) {
      setError(result.error ?? "Could not change that member's roles.");
      return;
    }
    setOpenId(null);
    // If you just changed your OWN roles, your capabilities changed with
    // them — refresh so the Finances tab appears or disappears immediately.
    if (member.me) await refreshMe();
    await load();
  }

  async function setAdmin(member: ApiMember, isAdmin: boolean) {
    setError(null);
    setBusyId(member.id);
    const result = await sendJson<ApiMember>(
      `/api/members/${member.id}`,
      "PATCH",
      { isAdmin }
    );
    setBusyId(null);
    if (!result.ok) {
      setError(result.error ?? "Could not change that member's role.");
      return;
    }
    setOpenId(null);
    // Refetch rather than patching in place: the sort is admins-first, so the
    // row moves.
    await load();
  }

  /** Remove the member being confirmed, then drop their row. */
  async function confirmRemove() {
    if (!removing) return;
    setRemoveError(null);
    setRemoveBusy(true);
    const result = await sendJson<{ ok: true }>(
      `/api/members/${removing.id}`,
      "DELETE"
    );
    setRemoveBusy(false);
    if (!result.ok) {
      // Shown inside the dialog, where the choice was made.
      setRemoveError(result.error ?? "Could not remove that member.");
      return;
    }
    setRemoving(null);
    await load();
  }

  if (!members) return null;
  const opened = members.find((m) => m.id === openId) ?? null;

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-bold">Members</h1>
      </header>

      {/* Shown in the member's own window while that's open. */}
      {error && !opened && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
          {error}
        </p>
      )}

      <div className="space-y-2">
        {members.map((member) => (
          <button
            key={member.id}
            type="button"
            aria-label={`Open ${member.name}`}
            onClick={() => {
              setError(null);
              setOpenId(member.id);
            }}
            className="flex w-full items-center gap-3 rounded-xl border border-gray-200 bg-white p-4 text-left
              transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700/50"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-semibold text-white">
              {member.name.charAt(0).toUpperCase()}
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{member.name}</span>
                {member.me && <Badge tone="blue">You</Badge>}
                {member.isAdmin && <Badge tone="indigo">Admin</Badge>}
                {/* Offices are on the roster because the point of naming a
                    Safety Officer is that members can see who to call. */}
                {member.positions.map((position) => (
                  <Badge key={position} tone="green">
                    {POSITION_LABELS[position]}
                  </Badge>
                ))}
                {member.certificate && (
                  <Badge tone="gray">{member.certificate}</Badge>
                )}
                {/* Only worth saying when it's the unusual case. Every ordinary
                    member is a flying member, and a badge on all of them would
                    be noise that hides the one row it matters on. */}
                {!member.clubMember && (
                  <Badge tone="amber">Teaches here only</Badge>
                )}
              </div>
              <p className="truncate text-sm text-gray-500 dark:text-gray-400">
                {member.email ?? "no email"}
                {member.phone && ` · ${member.phone}`}
              </p>
            </div>
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-gray-400"
            >
              <path d="M8 6l4 4-4 4" />
            </svg>
          </button>
        ))}
      </div>

      <ConfirmModal
        open={removing !== null}
        title={`Remove ${removing?.name ?? "member"}?`}
        confirmLabel="Remove"
        tone="danger"
        busy={removeBusy}
        error={removeError}
        onConfirm={confirmRemove}
        onCancel={() => setRemoving(null)}
      >
        <p>
          They won&apos;t be able to sign in, and they won&apos;t be billed dues
          or sent invoices from here on.
        </p>
        <p>
          Their flights stay in the log and in the airplane&apos;s totals, and
          their existing statement lines stay on the books.
        </p>
      </ConfirmModal>

      {opened && (
        <MemberModal
          key={opened.id}
          member={opened}
          admin={Boolean(me?.isAdmin)}
          busy={busyId === opened.id}
          error={error}
          onClose={() => setOpenId(null)}
          onSave={(roles) => saveRoles(opened, roles)}
          onAdmin={(isAdmin) => setAdmin(opened, isAdmin)}
          onRemove={() => {
            setRemoveError(null);
            setOpenId(null);
            setRemoving(opened);
          }}
        />
      )}
    </div>
  );
}

/**
 * One member: how to reach them, and — for an admin, the server re-checks —
 * whether they fly here, which offices they hold, the admin flag and Remove.
 *
 * Membership and offices live on one screen because they answer the same question from
 * different sides, and because the CFI case only makes sense read together:
 * "Flight Instructor" plus "flies here" is a member who also teaches, and
 * without "flies here" it's a visiting instructor. Every office is listed with
 * what it actually lets someone do, since "Finance Officer" is the difference
 * between seeing your own charges and seeing the whole club's.
 */
function MemberModal({
  member,
  admin,
  busy,
  error,
  onClose,
  onSave,
  onAdmin,
  onRemove,
}: {
  member: ApiMember;
  /** The viewer is an admin, so the controls are theirs to use. */
  admin: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (roles: { positions: Position[]; clubMember: boolean }) => void;
  onAdmin: (isAdmin: boolean) => void;
  onRemove: () => void;
}) {
  const [selected, setSelected] = useState<Position[]>(member.positions);
  const [clubMember, setClubMember] = useState(member.clubMember);

  function toggle(position: Position) {
    setSelected((current) =>
      current.includes(position)
        ? current.filter((p) => p !== position)
        : [...current, position]
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={member.name}
      subtitle={`Joined ${formatFullDate(new Date(member.joinedAt))}`}
      footer={
        admin ? (
          <>
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Close
            </Button>
            <Button
              onClick={() => onSave({ positions: selected, clubMember })}
              disabled={busy}
            >
              {busy ? <LoadingDots size="sm" /> : "Save"}
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="space-y-3">
        <ContactLinks member={member} />
        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
            {error}
          </p>
        )}
        {admin && (
          <>
        {/* Membership first: it decides whether half the app exists for this
            account, which the office list below does not. */}
        <button
          type="button"
          onClick={() => setClubMember((v) => !v)}
          aria-pressed={clubMember}
          disabled={member.isAdmin}
          className="flex w-full items-start gap-3 rounded-lg border border-gray-200 px-3 py-2 text-left transition-colors hover:bg-gray-50 disabled:opacity-60 disabled:hover:bg-transparent dark:border-gray-700 dark:hover:bg-gray-700/50"
        >
          <span
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 text-white transition-colors ${
              clubMember
                ? "border-green-500 bg-green-500"
                : "border-gray-300 dark:border-gray-600"
            }`}
          >
            {clubMember && (
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
                <path
                  fillRule="evenodd"
                  d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0L3.3 9.7a1 1 0 1 1 1.4-1.4l3.8 3.8 6.8-6.8a1 1 0 0 1 1.4 0Z"
                  clipRule="evenodd"
                />
              </svg>
            )}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-medium">
              Flying member of the club
            </span>
            <span className="block text-xs text-gray-500 dark:text-gray-400">
              {member.isAdmin
                ? "Always on for an admin."
                : clubMember
                  ? "Books the airplane, files flights, gets a monthly statement."
                  : "Teaches here only: signs lessons, doesn't book, isn't billed."}
            </span>
          </span>
        </button>

        <ul className="space-y-1">
          {POSITIONS.map((position) => {
            const on = selected.includes(position);
            return (
              <li key={position}>
                <button
                  type="button"
                  onClick={() => toggle(position)}
                  aria-pressed={on}
                  className="flex w-full items-start gap-3 rounded-lg border border-gray-200 px-3 py-2 text-left transition-colors hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-700/50"
                >
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 text-white transition-colors ${
                      on
                        ? "border-green-500 bg-green-500"
                        : "border-gray-300 dark:border-gray-600"
                    }`}
                  >
                    {on && (
                      <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
                        <path
                          fillRule="evenodd"
                          d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0L3.3 9.7a1 1 0 1 1 1.4-1.4l3.8 3.8 6.8-6.8a1 1 0 0 1 1.4 0Z"
                          clipRule="evenodd"
                        />
                      </svg>
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">
                      {POSITION_LABELS[position]}
                    </span>
                    <span className="block text-xs text-gray-500 dark:text-gray-400">
                      {POSITION_BLURBS[position]}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {/* The two that aren't a tick: they happen on the spot, apart from
            Save, so they sit under everything Save covers. */}
        <div className="flex items-center justify-between gap-3 border-t border-gray-200 pt-3 dark:border-gray-700">
          <Button
            variant="secondary"
            className="min-h-11"
            disabled={busy}
            onClick={() => onAdmin(!member.isAdmin)}
          >
            {member.isAdmin ? "Remove admin" : "Make admin"}
          </Button>
          {/* Not on your own row or an admin's: the server refuses both
              (removalError), and a button that can only fail is noise. */}
          {!member.me && !member.isAdmin && (
            <Button
              variant="ghost"
              destructive
              className="min-h-11 text-red-600 dark:text-red-400"
              disabled={busy}
              onClick={onRemove}
            >
              Remove
            </Button>
          )}
        </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Email and phone as things to tap, which on a phone is why you looked. */
function ContactLinks({ member }: { member: ApiMember }) {
  const row = "flex min-h-11 items-center justify-between gap-3 text-sm";
  const link = "truncate text-indigo-600 hover:underline dark:text-indigo-400";
  if (!member.email && !member.phone) return null;
  return (
    <div className="divide-y divide-gray-200 border-y border-gray-200 dark:divide-gray-700 dark:border-gray-700">
      {member.email && (
        <div className={row}>
          <span>Email</span>
          <a href={`mailto:${member.email}`} className={link}>
            {member.email}
          </a>
        </div>
      )}
      {member.phone && (
        <div className={row}>
          <span>Phone</span>
          <a href={`tel:${member.phone}`} className={link}>
            {member.phone}
          </a>
        </div>
      )}
    </div>
  );
}
