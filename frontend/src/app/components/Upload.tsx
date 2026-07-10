import { useState, useRef } from "react";
import { Upload as UploadIcon, FileSpreadsheet, X, CheckCircle2 } from "lucide-react";
import api from "../lib/api";

interface BatchUploadResult {
  file_name: string;
  status: "COMPLETED" | "FAILED" | "SKIPPED";
  upload_id?: number;
  period_start?: string;
  period_end?: string;
  sales_created?: number;
  error?: string;
}

interface BatchUploadResponse {
  message: string;
  total_files: number;
  successful_uploads: number;
  failed_uploads: number;
  skipped_uploads?: number;
  results: BatchUploadResult[];
}

const isExcelFile = (file: File) =>
  file.name.toLowerCase().endsWith(".xlsx") || file.name.toLowerCase().endsWith(".xls");

export function Upload() {
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadResults, setUploadResults] = useState<BatchUploadResult[] | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isComplete, setIsComplete] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files).filter(isExcelFile);
    if (files.length) {
      setSelectedFiles(files);
      setUploadResults(null);
      setErrorMessage(null);
      setIsComplete(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files).filter(isExcelFile) : [];
    setSelectedFiles(files);
    setUploadResults(null);
    setErrorMessage(null);
    setIsComplete(false);
  };

  const handleProcess = async () => {
    if (selectedFiles.length === 0) return;

    setErrorMessage(null);
    setIsProcessing(true);
    setUploadProgress(0);
    setUploadResults(null);

    const formData = new FormData();
    selectedFiles.forEach((file) => {
      formData.append("files", file);
    });

    try {
      const response = await api.post<BatchUploadResponse>("uploads/batch/", formData, {
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total) {
            setUploadProgress(Math.round((progressEvent.loaded * 100) / progressEvent.total));
          }
        },
      });

      setUploadResults(response.data.results);
      setIsComplete(true);
      setUploadProgress(100);
      window.dispatchEvent(new Event("uploadHistoryRefresh"));
    } catch (error: any) {
      const message = error?.response?.data?.error || error?.message || "Upload failed";
      setErrorMessage(message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReset = () => {
    setSelectedFiles([]);
    setUploadResults(null);
    setIsComplete(false);
    setIsProcessing(false);
    setUploadProgress(0);
    setErrorMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const summary = uploadResults
    ? {
        completed: uploadResults.filter((item) => item.status === "COMPLETED").length,
        failed: uploadResults.filter((item) => item.status === "FAILED").length,
        skipped: uploadResults.filter((item) => item.status === "SKIPPED").length,
      }
    : null;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="bg-white rounded-xl shadow-sm border border-border p-6">
        <h2 className="mb-2">Upload Excel Files</h2>
        <p className="text-muted-foreground mb-6">
          Upload your KPI data in Excel format (.xlsx or .xls) to analyze and visualize metrics.
          You may select multiple files in one request.
        </p>

        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-xl p-8 text-center transition-all ${
            isDragging
              ? "border-blue-500 bg-blue-50"
              : "border-border hover:border-blue-400 hover:bg-gray-50"
          }`}
        >
          <div className="flex flex-col items-center gap-4">
            <div className="w-16 h-16 bg-gradient-to-br from-blue-500 to-blue-600 rounded-xl flex items-center justify-center">
              <UploadIcon className="w-8 h-8 text-white" />
            </div>
            <div>
              <h3 className="mb-2">Drag & Drop Excel files here</h3>
              <p className="text-muted-foreground mb-4">or click to browse and select multiple files</p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".xlsx,.xls"
                onChange={handleFileSelect}
                className="hidden"
                id="file-upload"
              />
              <label htmlFor="file-upload">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-6 py-3 bg-gradient-to-r from-blue-500 to-blue-600 text-white rounded-lg hover:shadow-lg transition-all"
                >
                  Choose Files
                </button>
              </label>
            </div>
            <p className="text-sm text-muted-foreground">
              Supported formats: .xlsx, .xls (Max size: 10MB per file)
            </p>
          </div>
        </div>

        {selectedFiles.length > 0 && (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-border p-4 bg-gray-50">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-medium">Selected files</h3>
                  <p className="text-sm text-muted-foreground">
                    {selectedFiles.length} file{selectedFiles.length > 1 ? "s" : ""} selected
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleReset}
                  className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-gray-100"
                >
                  Clear selection
                </button>
              </div>

              <div className="mt-4 space-y-2">
                {selectedFiles.map((file, index) => (
                  <div key={`${file.name}-${file.size}-${index}`} className="flex items-center justify-between rounded-lg bg-white p-3 shadow-sm">
                    <div>
                      <p className="font-medium truncate">{file.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {(file.size / 1024).toFixed(2)} KB
                      </p>
                    </div>
                    <span className="text-xs rounded-full bg-slate-100 px-3 py-1 text-slate-700">Excel</span>
                  </div>
                ))}
              </div>
            </div>

            {errorMessage && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {errorMessage}
              </div>
            )}

            <div className="space-y-3">
              <button
                onClick={handleProcess}
                disabled={isProcessing || selectedFiles.length === 0}
                className="w-full py-3 bg-gradient-to-r from-blue-500 to-blue-600 text-white rounded-lg hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isProcessing ? "Uploading..." : "Upload Selected Files"}
              </button>

              {isProcessing && (
                <div className="rounded-lg border border-border bg-white p-3 text-sm">
                  <div className="mb-2 flex items-center justify-between text-sm text-muted-foreground">
                    <span>Upload progress</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-blue-500" style={{ width: `${uploadProgress}%` }} />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {uploadResults && (
          <div className="mt-6 rounded-xl border border-border bg-gray-50 p-4">
            <h3 className="text-sm font-semibold">Upload Results</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-green-50 p-3 text-sm text-green-700">Completed: {summary?.completed ?? 0}</div>
              <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">Failed: {summary?.failed ?? 0}</div>
              <div className="rounded-lg bg-orange-50 p-3 text-sm text-orange-700">Skipped: {summary?.skipped ?? 0}</div>
            </div>

            <div className="mt-4 space-y-3">
              {uploadResults.map((result, index) => {
                const statusStyles =
                  result.status === "COMPLETED"
                    ? "border-green-200 bg-green-50 text-green-800"
                    : result.status === "FAILED"
                    ? "border-red-200 bg-red-50 text-red-800"
                    : "border-orange-200 bg-orange-50 text-orange-800";

                return (
                  <div key={`${result.file_name}-${index}`} className={`rounded-xl border p-4 ${statusStyles}`}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-medium">{result.file_name}</p>
                        <p className="text-sm text-muted-foreground">
                          {result.period_start && result.period_end
                            ? `${result.period_start} → ${result.period_end}`
                            : "Period not parsed"}
                        </p>
                      </div>
                      <span className="rounded-full border px-3 py-1 text-xs font-semibold uppercase">
                        {result.status}
                      </span>
                    </div>
                    <div className="mt-3 grid gap-3 sm:grid-cols-3 text-sm">
                      {result.sales_created !== undefined && (
                        <div>
                          <p className="text-muted-foreground">Sales created</p>
                          <p className="font-medium">{result.sales_created}</p>
                        </div>
                      )}
                      {result.upload_id !== undefined && (
                        <div>
                          <p className="text-muted-foreground">Upload ID</p>
                          <p className="font-medium">{result.upload_id}</p>
                        </div>
                      )}
                      {result.error && (
                        <div className="sm:col-span-3">
                          <p className="text-muted-foreground">Error</p>
                          <p className="font-medium">{result.error}</p>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Upload Guidelines */}
      <div className="bg-white rounded-xl shadow-sm border border-border p-6">
        <h3 className="mb-4">File Format Guidelines</h3>
        <div className="space-y-3">
          <div className="flex items-start gap-3">
            <div className="w-6 h-6 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
              <span className="text-xs text-blue-600">1</span>
            </div>
            <div>
              <h4 className="text-sm">Excel Format</h4>
              <p className="text-sm text-muted-foreground">
                Ensure your file is in .xlsx or .xls format
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-6 h-6 bg-yellow-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
              <span className="text-xs text-yellow-600">2</span>
            </div>
            <div>
              <h4 className="text-sm">Required Columns</h4>
              <p className="text-sm text-muted-foreground">
                Your Excel file must contain these columns: <strong>Date</strong> (YYYY-MM-DD format), <strong>Product</strong> (product name), <strong>Quantity</strong> (numeric), <strong>Revenue</strong> (numeric)
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-6 h-6 bg-green-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
              <span className="text-xs text-green-600">3</span>
            </div>
            <div>
              <h4 className="text-sm">Data Format</h4>
              <p className="text-sm text-muted-foreground">
                Dates should be in YYYY-MM-DD format. Product names must match existing products in the system. Quantity and Revenue should be positive numbers
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-6 h-6 bg-red-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
              <span className="text-xs text-red-600">4</span>
            </div>
            <div>
              <h4 className="text-sm">File Size</h4>
              <p className="text-sm text-muted-foreground">
                Maximum file size is 10MB for optimal processing
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
