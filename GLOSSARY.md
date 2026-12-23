# MarkdownVibez

A browser-based editor for folders of Markdown notes, with an editing experience modelled on Obsidian.

## Language

### Editing

**Live Preview**:
The editing mode where a **Note** looks formatted and its Markdown symbols appear only around the cursor.
_Avoid_: WYSIWYG, visual mode

**Source Mode**:
The editing mode where a **Note** is shown as plain Markdown text.
_Avoid_: Markdown mode, code view

**Reading Mode**:
The formatted view of a **Note** that cannot be edited.
_Avoid_: Preview, view mode

**Untouched Text**:
Every part of a **Note** the user did not edit. Saving leaves it exactly as it was.

### Notes

**Note**:
A single Markdown file.
_Avoid_: Document, page

**Wikilink**:
A `[[...]]` reference from one **Note** to another.
_Avoid_: Internal link

**Embed**:
A `![[...]]` reference that shows an image or another **Note** in place.
_Avoid_: Transclusion

**Backlink**:
A link to the current **Note**, seen from that **Note**.
_Avoid_: Incoming link, reference

### Files

**Workspace**:
The folder of **Notes** the user has opened, including all its nested folders. It is either a folder on disk or the **Browser Notes**.
_Avoid_: Vault, project

**Browser Notes**:
A **Workspace** kept inside the browser instead of on disk, for computers where opening folders is blocked.
_Avoid_: Local storage, offline notes

**Attachment**:
A non-Markdown file, such as an image, stored in the **Workspace** for use in a **Note**.
_Avoid_: Asset, media
