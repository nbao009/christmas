import { useState } from 'react';

export interface SessionMediaItem {
  id: string;
  kind: 'photo' | 'video';
  url: string;
  thumbnailUrl: string;
  blob: Blob;
  filename: string;
  createdAt: number;
}

interface SessionGalleryDrawerProps {
  open: boolean;
  items: SessionMediaItem[];
  onClose: () => void;
  onDownloadItem: (item: SessionMediaItem) => void;
  onDownloadMany: (items: SessionMediaItem[]) => void;
  onDeleteItem: (id: string) => void;
}

export function SessionGalleryDrawer({
  open,
  items,
  onClose,
  onDownloadItem,
  onDownloadMany,
  onDeleteItem,
}: SessionGalleryDrawerProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [previewId, setPreviewId] = useState<string | null>(null);

  if (!open) return null;

  const activePreview =
    previewId !== null ? items.find((i) => i.id === previewId) ?? null : null;

  const selectedItems = items.filter((item) => selectedIds.has(item.id));
  const downloadBatchTargets =
    selectedItems.length > 0 ? selectedItems : items;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleDelete = (id: string) => {
    if (previewId === id) setPreviewId(null);
    setSelectedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    onDeleteItem(id);
  };

  return (
    <div
      className="ar-gallery-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Session media gallery"
      onClick={onClose}
    >
      <div
        className="ar-gallery-drawer"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ar-gallery-header">
          <div className="ar-gallery-actions">
            {activePreview ? (
              <button
                type="button"
                className="ar-gallery-icon-btn"
                onClick={() => setPreviewId(null)}
                aria-label="Back to gallery"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
            ) : (
              items.length > 0 && (
                <button
                  type="button"
                  className="ar-gallery-icon-btn"
                  onClick={() => onDownloadMany(downloadBatchTargets)}
                  aria-label={
                    selectedItems.length > 0
                      ? 'Download selected media'
                      : 'Download all media'
                  }
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                </button>
              )
            )}
          </div>

          <button
            type="button"
            className="ar-gallery-icon-btn"
            onClick={() => {
              setPreviewId(null);
              onClose();
            }}
            aria-label="Close gallery"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {activePreview ? (
          <div className="ar-gallery-preview">
            <div className="ar-gallery-preview-stage">
              {activePreview.kind === 'photo' ? (
                <img
                  src={activePreview.url}
                  alt=""
                  className="ar-gallery-preview-media"
                />
              ) : (
                <video
                  src={activePreview.url}
                  controls
                  autoPlay
                  playsInline
                  loop
                  className="ar-gallery-preview-media"
                />
              )}
            </div>
            <div className="ar-gallery-preview-bar">
              <button
                type="button"
                className="ar-gallery-icon-btn"
                onClick={() => onDownloadItem(activePreview)}
                aria-label="Download media"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
              </button>
              <button
                type="button"
                className="ar-gallery-icon-btn is-danger"
                onClick={() => handleDelete(activePreview.id)}
                aria-label="Delete media"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                  <path d="M10 11v6" />
                  <path d="M14 11v6" />
                </svg>
              </button>
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="ar-gallery-empty" aria-hidden="true">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
            </svg>
          </div>
        ) : (
          <div className="ar-gallery-grid">
            {items.map((item) => {
              const isSelected = selectedIds.has(item.id);
              return (
                <div
                  key={item.id}
                  className={`ar-gallery-card ${isSelected ? 'is-selected' : ''}`}
                >
                  <button
                    type="button"
                    className="ar-gallery-thumb-btn"
                    onClick={() => setPreviewId(item.id)}
                    aria-label={
                      item.kind === 'video' ? 'Preview video' : 'Preview photo'
                    }
                  >
                    <img
                      src={item.thumbnailUrl}
                      alt=""
                      className="ar-gallery-thumb"
                    />
                    {item.kind === 'video' && (
                      <span className="ar-gallery-video-pill" aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                          <polygon points="6 4 20 12 6 20 6 4" />
                        </svg>
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    className={`ar-card-check ${isSelected ? 'is-checked' : ''}`}
                    onClick={() => toggleSelect(item.id)}
                    aria-label={isSelected ? 'Deselect item' : 'Select item'}
                  >
                    {isSelected && (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </button>

                  <div className="ar-card-actions">
                    <button
                      type="button"
                      className="ar-card-mini-btn"
                      onClick={() => onDownloadItem(item)}
                      aria-label="Download item"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="ar-card-mini-btn is-danger"
                      onClick={() => handleDelete(item.id)}
                      aria-label="Delete item"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                      </svg>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
