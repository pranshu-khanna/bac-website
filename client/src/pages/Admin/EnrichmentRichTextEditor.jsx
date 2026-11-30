import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import TextAlign from "@tiptap/extension-text-align";
import "./EnrichmentRichTextEditor.scss";

function ToolbarButton({ title, active, disabled, onClick, children }) {
  return (
    <button
      type="button"
      className={`enr-rte-btn${active ? " is-active" : ""}`}
      title={title}
      aria-label={title}
      aria-pressed={active ? "true" : "false"}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/**
 * TipTap rich HTML editor for enrichment page body.
 */
export default function EnrichmentRichTextEditor({
  value = "",
  onChange,
  placeholder = "Write the public page body…",
}) {
  const [sourceMode, setSourceMode] = useState(false);
  const [sourceHtml, setSourceHtml] = useState(value || "");
  const lastEmitted = useRef(value || "");
  const applyingExternal = useRef(false);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
      }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: { rel: "noopener noreferrer" },
      }),
      Image.configure({
        allowBase64: true,
        HTMLAttributes: { class: "enr-rte-image" },
      }),
      Placeholder.configure({ placeholder }),
      TextAlign.configure({
        types: ["heading", "paragraph"],
      }),
    ],
    content: value || "",
    editorProps: {
      attributes: {
        class: "enr-rte-editor",
        "aria-label": "Page body",
      },
    },
    onUpdate: ({ editor: ed }) => {
      if (applyingExternal.current || sourceMode) return;
      const html = ed.isEmpty ? "" : ed.getHTML();
      if (html === lastEmitted.current) return;
      lastEmitted.current = html;
      setSourceHtml(html);
      onChange?.(html);
    },
  });

  useEffect(() => {
    if (!editor) return;
    const next = value || "";
    if (next === lastEmitted.current) return;
    lastEmitted.current = next;
    setSourceHtml(next);
    if (sourceMode) return;
    applyingExternal.current = true;
    editor.commands.setContent(next || "", { emitUpdate: false });
    applyingExternal.current = false;
  }, [value, editor, sourceMode]);

  if (!editor) {
    return <div className="enr-rte enr-rte--loading">Loading editor…</div>;
  }

  const disabled = sourceMode;

  const setLink = () => {
    const previous = editor.getAttributes("link").href || "https://";
    const url = window.prompt("Link URL", previous);
    if (url === null) return;
    const trimmed = url.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: trimmed }).run();
  };

  const insertImage = () => {
    const url = window.prompt("Image URL", "https://");
    if (!url) return;
    editor.chain().focus().setImage({ src: url.trim() }).run();
  };

  const applyBlock = (tag) => {
    const chain = editor.chain().focus();
    if (tag === "p") chain.setParagraph().run();
    else if (tag === "h2") chain.toggleHeading({ level: 2 }).run();
    else if (tag === "h3") chain.toggleHeading({ level: 3 }).run();
    else if (tag === "h4") chain.toggleHeading({ level: 4 }).run();
  };

  const currentBlock = editor.isActive("heading", { level: 2 })
    ? "h2"
    : editor.isActive("heading", { level: 3 })
      ? "h3"
      : editor.isActive("heading", { level: 4 })
        ? "h4"
        : "p";

  const toggleSource = () => {
    if (sourceMode) {
      const html = sourceHtml;
      lastEmitted.current = html;
      applyingExternal.current = true;
      editor.commands.setContent(html || "", { emitUpdate: false });
      applyingExternal.current = false;
      setSourceMode(false);
      onChange?.(html || "");
      return;
    }
    const html = editor.isEmpty ? "" : editor.getHTML();
    setSourceHtml(html);
    lastEmitted.current = html;
    setSourceMode(true);
  };

  return (
    <div className="enr-rte">
      <div className="enr-rte-toolbar" role="toolbar" aria-label="Formatting">
        <ToolbarButton
          title="Bold"
          active={editor.isActive("bold")}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <strong>B</strong>
        </ToolbarButton>
        <ToolbarButton
          title="Italic"
          active={editor.isActive("italic")}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <em>I</em>
        </ToolbarButton>
        <span className="enr-rte-sep" />
        <ToolbarButton title="Link" active={editor.isActive("link")} disabled={disabled} onClick={setLink}>
          Link
        </ToolbarButton>
        <ToolbarButton
          title="Unlink"
          disabled={disabled || !editor.isActive("link")}
          onClick={() => editor.chain().focus().unsetLink().run()}
        >
          Unlink
        </ToolbarButton>
        <span className="enr-rte-sep" />
        <ToolbarButton
          title="Bulleted list"
          active={editor.isActive("bulletList")}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          • List
        </ToolbarButton>
        <ToolbarButton
          title="Numbered list"
          active={editor.isActive("orderedList")}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          1. List
        </ToolbarButton>
        <ToolbarButton
          title="Blockquote"
          active={editor.isActive("blockquote")}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
        >
          Quote
        </ToolbarButton>
        <ToolbarButton title="Insert image" disabled={disabled} onClick={insertImage}>
          Image
        </ToolbarButton>
        <span className="enr-rte-sep" />
        <label className="enr-rte-select-wrap">
          <span className="enr-adm-sr-only">Block format</span>
          <select
            className="enr-rte-select"
            value={currentBlock}
            onChange={(e) => applyBlock(e.target.value)}
            disabled={disabled}
          >
            <option value="p">Paragraph</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
            <option value="h4">Heading 4</option>
          </select>
        </label>
        <ToolbarButton
          title="Source"
          active={sourceMode}
          onClick={toggleSource}
        >
          Source
        </ToolbarButton>
        <span className="enr-rte-sep" />
        <ToolbarButton
          title="Align left"
          active={editor.isActive({ textAlign: "left" })}
          disabled={disabled}
          onClick={() => editor.chain().focus().setTextAlign("left").run()}
        >
          Left
        </ToolbarButton>
        <ToolbarButton
          title="Align center"
          active={editor.isActive({ textAlign: "center" })}
          disabled={disabled}
          onClick={() => editor.chain().focus().setTextAlign("center").run()}
        >
          Center
        </ToolbarButton>
        <ToolbarButton
          title="Align right"
          active={editor.isActive({ textAlign: "right" })}
          disabled={disabled}
          onClick={() => editor.chain().focus().setTextAlign("right").run()}
        >
          Right
        </ToolbarButton>
        <ToolbarButton
          title="Justify"
          active={editor.isActive({ textAlign: "justify" })}
          disabled={disabled}
          onClick={() => editor.chain().focus().setTextAlign("justify").run()}
        >
          Justify
        </ToolbarButton>
      </div>

      {sourceMode ? (
        <textarea
          className="enr-rte-source"
          value={sourceHtml}
          onChange={(e) => {
            const html = e.target.value;
            setSourceHtml(html);
            lastEmitted.current = html;
            onChange?.(html);
          }}
          rows={16}
          spellCheck={false}
          aria-label="HTML source"
        />
      ) : (
        <EditorContent editor={editor} />
      )}

      <div className="enr-rte-footer">
        <span>Text format</span>
        <strong>TipTap · Full HTML</strong>
      </div>
    </div>
  );
}
