"use client";

import { useCallback, useEffect, useState } from "react";
import type { Project } from "@/shared/types";
import { call, desktop, messageOf } from "./client";
import { File, Folder } from "./icons";

interface Listing {
  root: string;
  path: string;
  entries?: { name: string; folder: boolean }[];
  text?: string;
}
interface Folders {
  path: string;
  parent: string | null;
  folders: string[];
}

const join = (a: string, b: string) => (a ? `${a}/${b}` : b);

export function Files({ project, changed, onProject }: { project: Project; changed: number; onProject: () => void }) {
  const [view, setView] = useState<Listing>();
  const [path, setPath] = useState("");
  const [problem, setProblem] = useState("");
  const [choosing, setChoosing] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await call<Listing>("GET", `/api/files?project=${project.id}&path=${encodeURIComponent(path)}`));
      setProblem("");
    } catch (e) {
      setProblem(messageOf(e));
    }
  }, [project.id, project.folder, path]);
  useEffect(() => void load(), [load, changed]);

  const setFolder = async (folder: string | null) => {
    try {
      await call("PATCH", `/api/projects/${project.id}`, { folder });
      setChoosing(false);
      onProject();
    } catch (e) {
      setProblem(messageOf(e));
    }
  };

  if (choosing) return <Choose start={project.folder} custom={Boolean(project.folder)} onPick={setFolder} onCancel={() => setChoosing(false)} />;

  const steps = path.split("/").filter(Boolean);
  return (
    <>
      <div className="group">
        <p className="quiet" style={{ overflowWrap: "anywhere" }}>
          Models work in {view?.root ?? "the project's folder"}
        </p>
        <div className="row wrap">
          <button
            className="button"
            onClick={async () => {
              // The desktop app has the system's own folder chooser.
              const app = desktop();
              if (!app) return setChoosing(true);
              try {
                const picked = await app.pickFolder();
                if (picked) void setFolder(picked);
              } catch (e) {
                setProblem(messageOf(e, "The folder couldn't be chosen."));
              }
            }}
          >
            Use another folder
          </button>
          {project.folder && desktop() && (
            <button className="button" onClick={() => setFolder(null)}>
              Go back to its own folder
            </button>
          )}
        </div>
      </div>
      <div className="group">
        <div className="crumbs">
          <button className="plain" onClick={() => setPath("")}>
            {project.name}
          </button>
          {steps.map((s, i) => (
            <span key={i}>
              /
              <button className="plain" onClick={() => setPath(steps.slice(0, i + 1).join("/"))}>
                {s}
              </button>
            </span>
          ))}
        </div>
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        {view?.entries && (
          <div className="listing">
            {view.entries.map((e) => (
              <button key={e.name} aria-label={`${e.folder ? "Folder" : "File"} ${e.name}`} onClick={() => setPath(join(view.path, e.name))}>
                {e.folder ? <Folder /> : <File />}
                {e.name}
              </button>
            ))}
            {view.entries.length === 0 && <p className="quiet">Empty. Files a model makes, or that you add to a message, show up here.</p>}
          </div>
        )}
        {view?.text !== undefined && !problem && (
          <pre className="file" tabIndex={0}>
            {view.text}
          </pre>
        )}
      </div>
    </>
  );
}

function Choose({ start, custom, onPick, onCancel }: { start?: string; custom: boolean; onPick: (f: string | null) => void; onCancel: () => void }) {
  const [at, setAt] = useState<Folders>();
  const [problem, setProblem] = useState("");
  const go = useCallback(async (path?: string) => {
    try {
      setAt(await call<Folders>("GET", `/api/folders${path ? `?path=${encodeURIComponent(path)}` : ""}`));
      setProblem("");
    } catch (e) {
      setProblem(messageOf(e));
    }
  }, []);
  useEffect(() => void go(start), [go, start]);

  return (
    <div className="group">
      <p className="quiet">
        Pick the folder the models should work in. Choose one you trust: Claude Code, Codex, Grok and Copilot CLI also follow the settings and scripts a
        project keeps in its own folder.
      </p>
      <p style={{ overflowWrap: "anywhere" }}>{at?.path}</p>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <div className="row wrap">
        <button className="button main" disabled={!at} onClick={() => onPick(at!.path)}>
          Use this folder
        </button>
        {custom && (
          <button className="button" onClick={() => onPick(null)}>
            Use its own folder
          </button>
        )}
        <button className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <div className="listing">
        {at?.parent && (
          <button onClick={() => go(at.parent!)}>
            <Folder /> Up one folder
          </button>
        )}
        {at?.folders.map((f) => (
          <button key={f} onClick={() => go(`${at.path.replace(/\/$/, "")}/${f}`)}>
            <Folder /> {f}
          </button>
        ))}
        {at?.folders.length === 0 && <p className="quiet">No folders in here.</p>}
      </div>
    </div>
  );
}
