import { useEffect, useState } from "react";
import { Calendar, Eye, FileSpreadsheet, Trash2 } from "lucide-react";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { NotificationModal } from "./NotificationModal";
import api from "../lib/api";
import { formatFileSize, parseFileSize } from "../lib/fileSize";

interface Uploader {
  name: string;
  last_name: string;
  role: string;
}

interface UploadHistoryItem {
  id: number;
  file_name: string;
  upload_date: string;
  period_start: string | null;
  period_end: string | null;
  status: string;
  records: number;
  file_size?: number;
  size?: string | number;
  size_display?: string;
  uploader?: Uploader;
}

interface UploadHistoryResponse {
  uploads?: UploadHistoryItem[];
  total_size?: number | string;
  total_size_bytes?: number;
  total_size_display?: string;
}

function getFileSizeBytes(upload: UploadHistoryItem) {
  const storedSize = parseFileSize(upload.file_size);
  if (storedSize && storedSize > 0) {
    return storedSize;
  }

  return parseFileSize(upload.size) ?? parseFileSize(upload.size_display) ?? storedSize ?? 0;
}

function getFileSizeDisplay(upload: UploadHistoryItem) {
  if (typeof upload.file_size === "number" && upload.file_size > 0) {
    return formatFileSize(upload.file_size);
  }

  if (upload.size_display) {
    return upload.size_display;
  }

  if (typeof upload.size === "string") {
    return upload.size;
  }

  return formatFileSize(getFileSizeBytes(upload));
}

const colorMap: Record<string, string> = {
  blue: "from-blue-500 to-blue-600",
  green: "from-green-500 to-green-600",
  yellow: "from-yellow-500 to-yellow-600",
  red: "from-red-500 to-red-600",
};

const colors = Object.keys(colorMap);

export function History() {
  const [uploadHistory, setUploadHistory] = useState<UploadHistoryItem[]>([]);
  const [totalSize, setTotalSize] = useState("0 B");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewData, setViewData] = useState<string[][] | null>(null);
  const [viewDataFileName, setViewDataFileName] = useState("");
  const [showViewDialog, setShowViewDialog] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteInProgress, setDeleteInProgress] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [uploadToDelete, setUploadToDelete] = useState<UploadHistoryItem | null>(null);

  const [notification, setNotification] = useState<{
    isOpen: boolean;
    type: 'success' | 'error' | 'warning' | 'info';
    title: string;
    message: string;
  }>({ isOpen: false, type: 'success', title: '', message: '' });

  useEffect(() => {
    fetchHistory();
  }, []);

  useEffect(() => {
    const handleRefresh = () => {
      fetchHistory();
    };

    window.addEventListener('uploadHistoryRefresh', handleRefresh);
    return () => window.removeEventListener('uploadHistoryRefresh', handleRefresh);
  }, []);

  const fetchHistory = async () => {
    setLoading(true);
    try {
      const response = await api.get<UploadHistoryResponse>("history/");
      const uploads = response.data.uploads || [];
      const calculatedTotalSize = uploads.reduce(
        (sum, item) => sum + getFileSizeBytes(item),
        0,
      );
      const responseTotalSize =
        parseFileSize(response.data.total_size) ??
        parseFileSize(response.data.total_size_bytes) ??
        calculatedTotalSize;

      setUploadHistory(uploads);
      setTotalSize(
        response.data.total_size_display || formatFileSize(responseTotalSize),
      );
    } catch (requestError) {
      console.error("Error fetching history:", requestError);
      setError("Failed to load upload history");
    } finally {
      setLoading(false);
    }
  };

  const handleViewData = async (uploadId: number, fileName: string) => {
    try {
      const response = await api.get(`history/${uploadId}/data/`);
      setViewData(response.data.data || []);
      setViewDataFileName(fileName);
      setShowViewDialog(true);
    } catch (requestError) {
      console.error("Error fetching upload data:", requestError);
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'Error',
        message: 'Error loading upload data',
      });
    }
  };

  const handleDeleteClick = (upload: UploadHistoryItem) => {
    setUploadToDelete(upload);
    setDeleteError(null);
    setShowDeleteConfirm(true);
  };

  const handleConfirmDelete = async () => {
    if (!uploadToDelete) return;

    setDeleteInProgress(true);
    setDeleteError(null);

    try {
      await api.delete(`history/${uploadToDelete.id}/delete/`);
      
      // Refresh the history list
      await fetchHistory();
      
      // Close the confirmation dialog
      setShowDeleteConfirm(false);
      setUploadToDelete(null);
    } catch (requestError: unknown) {
      console.error("Error deleting upload:", requestError);
      const errorMessage = requestError instanceof Error 
        ? requestError.message 
        : "Failed to delete upload";
      setDeleteError(errorMessage);
    } finally {
      setDeleteInProgress(false);
    }
  };

  const totalUploads = uploadHistory.length;
  const totalRecords = uploadHistory.reduce((sum, item) => sum + item.records, 0);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-border bg-white p-6 shadow-sm">
          <div className="flex h-64 items-center justify-center">
            <div className="text-center">
              <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-b-2 border-blue-600" />
              <p className="text-muted-foreground">Loading upload history...</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-border bg-white p-6 shadow-sm">
          <div className="flex h-64 items-center justify-center">
            <div className="text-center">
              <p className="mb-2 text-red-600">Error</p>
              <p className="text-muted-foreground">{error}</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-white p-6 shadow-sm">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h2 className="mb-1">Upload History</h2>
            <p className="text-muted-foreground">
              View uploaded files and inspect their raw data. For KPI analysis, use the dedicated KPI page.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 rounded-lg bg-gray-100 px-4 py-2">
              <Calendar className="h-4 w-4 text-muted-foreground" />
              <select className="border-none bg-transparent text-sm outline-none">
                <option>Last 30 days</option>
                <option>Last 90 days</option>
                <option>Last year</option>
                <option>All time</option>
              </select>
            </div>
          </div>
        </div>

        <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-lg border border-blue-200 bg-gradient-to-br from-blue-50 to-blue-100 p-4">
            <p className="mb-1 text-sm text-blue-700">Total Uploads</p>
            <p className="text-2xl text-blue-900">{totalUploads}</p>
          </div>
          <div className="rounded-lg border border-green-200 bg-gradient-to-br from-green-50 to-green-100 p-4">
            <p className="mb-1 text-sm text-green-700">Total Records</p>
            <p className="text-2xl text-green-900">{totalRecords.toLocaleString()}</p>
          </div>
          <div className="rounded-lg border border-yellow-200 bg-gradient-to-br from-yellow-50 to-yellow-100 p-4">
            <p className="mb-1 text-sm text-yellow-700">Total Size</p>
            <p className="text-2xl text-yellow-900">{totalSize}</p>
          </div>
        </div>

        <div className="space-y-3">
          {uploadHistory.length === 0 ? (
            <div className="py-12 text-center">
              <FileSpreadsheet className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
              <p className="text-muted-foreground">No uploads found</p>
            </div>
          ) : (
            uploadHistory.map((file, index) => (
              <div
                key={file.id}
                className="flex items-center justify-between rounded-lg border border-border p-4 transition-colors hover:bg-gray-50"
              >
                <div className="flex min-w-0 flex-1 items-center gap-4">
                  <div
                    className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br ${
                      colorMap[colors[index % colors.length]]
                    }`}
                  >
                    <FileSpreadsheet className="h-6 w-6 text-white" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <h4 className="mb-1 truncate">{file.file_name}</h4>
                    <div className="flex items-center gap-4 text-sm text-muted-foreground">
                      <span>{file.upload_date}</span>
                      <span>|</span>
                      <span>{getFileSizeDisplay(file)}</span>
                      <span>|</span>
                      <span>{file.records} records</span>
                      {file.uploader && (
                        <>
                          <span>|</span>
                          <span>
                            {file.uploader.name} {file.uploader.last_name} ({file.uploader.role})
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex-shrink-0">
                    <span
                      className={`rounded-full px-3 py-1 text-sm ${
                        file.status === "COMPLETED"
                          ? "bg-green-100 text-green-700"
                          : file.status === "PROCESSING"
                            ? "bg-yellow-100 text-yellow-700"
                            : "bg-red-100 text-red-700"
                      }`}
                    >
                      {file.status}
                    </span>
                  </div>
                </div>

                <div className="ml-4 flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleViewData(file.id, file.file_name)}
                    title="View raw upload data"
                  >
                    <Eye className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleDeleteClick(file)}
                    title="Delete this upload and all associated data"
                    className="text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* View Data Dialog */}
      <Dialog open={showViewDialog} onOpenChange={setShowViewDialog}>
        <DialogContent className="max-h-[90vh] max-w-7xl overflow-auto">
          <DialogHeader>
            <DialogTitle>Upload Data: {viewDataFileName}</DialogTitle>
          </DialogHeader>

          <div className="mt-4">
            {viewData ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse border border-gray-300 text-sm">
                  <tbody>
                    {viewData.map((row, rowIndex) => (
                      <tr
                        key={rowIndex}
                        className={rowIndex === 0 ? "bg-gray-100 font-medium" : ""}
                      >
                        {row.map((cell, cellIndex) => (
                          <td
                            key={cellIndex}
                            className="border border-gray-300 px-3 py-2"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-center text-muted-foreground">Loading data...</p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Upload</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            {deleteError && (
              <div className="rounded-lg bg-red-50 p-4 text-sm text-red-600">
                <p className="font-medium">Error deleting upload:</p>
                <p>{deleteError}</p>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                Are you sure you want to permanently delete this upload?
              </p>
              {uploadToDelete && (
                <div className="rounded-lg bg-gray-100 p-3">
                  <p className="font-medium text-sm">{uploadToDelete.file_name}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {uploadToDelete.records} records - {getFileSizeDisplay(uploadToDelete)}
                  </p>
                </div>
              )}
              <p className="text-sm text-red-600">
                This will permanently delete:
              </p>
              <ul className="text-sm text-red-600 list-disc list-inside space-y-1">
                <li>The uploaded file</li>
                <li>All sales data from this upload</li>
                <li>Dependent KPI calculations</li>
              </ul>
              <p className="text-sm font-medium text-red-700">
                This action cannot be undone.
              </p>
            </div>

            <div className="flex gap-3 justify-end pt-4">
              <Button
                variant="outline"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setUploadToDelete(null);
                }}
                disabled={deleteInProgress}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={handleConfirmDelete}
                disabled={deleteInProgress}
              >
                {deleteInProgress ? "Deleting..." : "Delete Permanently"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <NotificationModal
        isOpen={notification.isOpen}
        type={notification.type}
        title={notification.title}
        message={notification.message}
        onClose={() => setNotification({ ...notification, isOpen: false })}
        autoCloseDelay={notification.type === 'success' ? 3000 : undefined}
      />
    </div>
  );
}
