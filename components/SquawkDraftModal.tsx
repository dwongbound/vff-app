"use client";
// "Something's wrong with the airplane" form, used by the checkouts
// and the post-flight entry.
//
// It doesn't post anything: it hands a draft back to the parent, which files
// the squawk after its own row exists (a squawk found on the walkaround wants
// to point at that checkout; one found after landing wants the flight). That
// also means photos taken here ride along and get uploaded once there's an id
// to attach them to.
import { useEffect, useState } from "react";
import Button from "./common/Button";
import Modal from "./common/Modal";
import Input from "./common/Input";
import Textarea from "./common/Textarea";
import PhotoUploader from "./PhotoUploader";

export interface SquawkDraft {
  title: string;
  description: string;
  photos: File[];
}

export default function SquawkDraftModal({
  open,
  onClose,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  onAdd: (draft: SquawkDraft) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setDescription("");
    setPhotos([]);
    setError(null);
  }, [open]);

  function add() {
    if (!title.trim()) {
      setError("Say what's wrong in a few words.");
      return;
    }
    onAdd({ title: title.trim(), description: description.trim(), photos });
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Report a squawk"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button onClick={add}>Add</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input
          label="What's wrong?"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Left brake feels soft"
          error={error}
        />
        <Textarea
          label="Details (optional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="When you noticed it, and how bad it is"
        />
        {/* No severity picker: what a squawk MEANS for dispatch is the Safety
            Officer's call, not the reporter's. It files as "New". */}
        <PhotoUploader
          files={photos}
          onChange={setPhotos}
          label="Photos (optional)"
        />
        <p className="text-xs text-gray-500 dark:text-gray-400">
          The Safety Officer reviews it and decides whether the airplane still
          flies.
        </p>
      </div>
    </Modal>
  );
}
