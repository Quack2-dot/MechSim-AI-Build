import React, { useRef, useState } from 'react';
import { FileText, Loader2, Trash2, Upload, X, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react';
import type { StudyMaterial } from '../types/mechsim.ts';

interface StudyMaterialsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  materials: StudyMaterial[];
  onAddMaterial: (material: StudyMaterial) => void;
  onToggleMaterial: (id: string) => void;
  onRemoveMaterial: (id: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function StudyMaterialsPanel({
  isOpen,
  onClose,
  materials,
  onAddMaterial,
  onToggleMaterial,
  onRemoveMaterial,
}: StudyMaterialsPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!isOpen) return null;

  const processFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    setIsUploading(true);

    try {
      for (const file of Array.from(files)) {
        const formData = new FormData();
        formData.append('file', file);

        const res = await fetch('/api/materials/extract', {
          method: 'POST',
          body: formData,
        });

        const data = (await res.json()) as {
          error?: string;
          name?: string;
          mimeType?: string;
          sizeBytes?: number;
          extractedText?: string;
          topics?: string[];
        };

        if (!res.ok) {
          throw new Error(data.error || `Failed to extract content from "${file.name}".`);
        }

        if (!data.extractedText) {
          throw new Error(`No readable study content was found in "${file.name}".`);
        }

        const newMaterial: StudyMaterial = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: data.name || file.name,
          mimeType: data.mimeType || file.type,
          sizeBytes: data.sizeBytes ?? file.size,
          extractedText: data.extractedText,
          topics: Array.isArray(data.topics) ? data.topics : [],
          active: true,
          uploadedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };

        onAddMaterial(newMaterial);
      }
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Could not read the uploaded study file.'
      );
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void processFiles(e.dataTransfer.files);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="study-materials-title"
    >
      <div className="w-full max-w-2xl max-h-[86vh] rounded-2xl bg-[#11192B] border border-slate-800 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div>
            <h2 id="study-materials-title" className="text-lg font-semibold text-slate-100">
              Study Materials
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Upload lecture PDFs, notes, or homework photos. Extracted text is used as primary context.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close study materials"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
              isDragging
                ? 'border-blue-400 bg-blue-950/25'
                : 'border-slate-700/80 bg-[#0B101B] hover:border-slate-600'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md,.csv,.tex,.png,.jpg,.jpeg,.webp"
              multiple
              className="hidden"
              onChange={(e) => void processFiles(e.target.files)}
            />

            <div className="flex flex-col items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-slate-800/80 border border-slate-700 flex items-center justify-center text-blue-400">
                {isUploading ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Upload className="w-5 h-5" />
                )}
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-200">
                  {isUploading
                    ? 'Extracting readable content from file...'
                    : 'Drop lecture PDFs, notes, or problem images here'}
                </p>
                <p className="text-xs text-slate-400">
                  Supported: PDF, TXT, MD, CSV, PNG, JPG, WEBP up to 15 MB
                </p>
              </div>
              <button
                type="button"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white transition-colors cursor-pointer"
              >
                {isUploading ? 'Processing...' : 'Choose File'}
              </button>
            </div>
          </div>

          {uploadError && (
            <div className="flex items-start gap-2.5 rounded-xl bg-red-950/40 border border-red-800/60 px-4 py-3 text-sm text-red-200">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{uploadError}</span>
            </div>
          )}

          {/* Uploaded Materials List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Uploaded Documents ({materials.length})</span>
              <span>
                Active in Tutor Context: {materials.filter((m) => m.active).length}
              </span>
            </div>

            {materials.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#0B101B] px-4 py-6 text-center text-sm text-slate-400">
                No study materials uploaded yet. Upload your lecture slides or problem set to ground tutoring and practice questions.
              </div>
            ) : (
              <div className="space-y-2.5">
                {materials.map((mat) => {
                  const isExpanded = expandedId === mat.id;
                  return (
                    <div
                      key={mat.id}
                      className="rounded-xl border border-slate-800 bg-[#0B101B] overflow-hidden"
                    >
                      <div className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={mat.active}
                            onChange={() => onToggleMaterial(mat.id)}
                            aria-label={`Include ${mat.name} in tutoring context`}
                            className="rounded border-slate-700 bg-slate-900 text-blue-500 focus:ring-blue-500 shrink-0"
                          />
                          <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-100 truncate">
                              {mat.name}
                            </div>
                            <div className="text-xs text-slate-400 truncate">
                              {formatBytes(mat.sizeBytes)}
                              <span aria-hidden="true"> · </span>
                              Uploaded {mat.uploadedAt}
                              {mat.topics.length > 0 && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span>{mat.topics.join(', ')}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : mat.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            {isExpanded ? (
                              <>
                                Hide <ChevronUp className="w-3.5 h-3.5" />
                              </>
                            ) : (
                              <>
                                Preview <ChevronDown className="w-3.5 h-3.5" />
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveMaterial(mat.id)}
                            aria-label={`Remove ${mat.name}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="px-4 pb-3 pt-2 border-t border-slate-800/80">
                          <pre className="text-xs font-mono text-slate-300 whitespace-pre-wrap max-h-48 overflow-y-auto leading-relaxed">
                            {mat.extractedText}
                          </pre>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
