import { useEffect, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import api from '../lib/api';
import { formatFileSize, parseFileSize } from '../lib/fileSize';

interface UploaderInfo {
  name: string;
  last_name: string;
  role: string;
}

interface UploadHistoryItem {
  id: number;
  file_name: string;
  upload_date: string;
  status: string;
  records: number;
  file_size?: number;
  size?: string | number;
  size_display?: string;
  uploader?: UploaderInfo | null;
}

interface UploadHistoryResponse {
  uploads?: UploadHistoryItem[];
}

const getFileSizeBytes = (upload: UploadHistoryItem) => {
  const storedSize = parseFileSize(upload.file_size);
  if (storedSize && storedSize > 0) {
    return storedSize;
  }

  return (
    parseFileSize(upload.size) ??
    parseFileSize(upload.size_display) ??
    storedSize ??
    0
  );
};

const getFileSizeDisplay = (upload: UploadHistoryItem) => {
  if (typeof upload.file_size === 'number' && upload.file_size > 0) {
    return formatFileSize(upload.file_size);
  }

  if (upload.size_display) {
    return upload.size_display;
  }

  if (typeof upload.size === 'string') {
    return upload.size;
  }

  return formatFileSize(getFileSizeBytes(upload));
};

const getUploaderDisplay = (upload: UploadHistoryItem) => {
  if (upload.uploader) {
    const fullName = [upload.uploader.name, upload.uploader.last_name]
      .filter(Boolean)
      .join(' ')
      .trim();

    return fullName || upload.uploader.role || 'Unknown';
  }

  return 'You';
};

const getStatusClass = (status: string) => {
  const normalized = status?.toLowerCase() ?? '';
  if (normalized.includes('completed')) {
    return 'bg-green-100 text-green-700';
  }
  if (normalized.includes('processing')) {
    return 'bg-amber-100 text-amber-700';
  }
  return 'bg-slate-100 text-slate-700';
};

export function LatestUploadedFiles() {
  const [uploads, setUploads] = useState<UploadHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchRecentUploads = async () => {
      setLoading(true);
      setError(null);

      try {
        const response = await api.get<UploadHistoryResponse>('history/');
        setUploads((response.data.uploads || []).slice(0, 5));
      } catch (requestError) {
        console.error('Failed to load latest uploaded files', requestError);
        setError('Failed to load recent uploads.');
      } finally {
        setLoading(false);
      }
    };

    fetchRecentUploads();
  }, []);

  return (
    <div className="bg-white rounded-xl shadow-sm border border-border p-6">
      <div className="mb-4">
        <h3>Latest Uploaded Files</h3>
        <p className="text-sm text-muted-foreground">
          The latest Excel uploads from your account.
        </p>
      </div>

      {loading ? (
        <div className="flex items-center gap-3 rounded-xl border border-border bg-gray-50 px-4 py-5 text-sm text-muted-foreground">
          <div className="h-4 w-4 animate-spin rounded-full border-b-2 border-blue-600" />
          Loading recent uploads...
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-5 text-sm text-red-700">
          {error}
        </div>
      ) : uploads.length === 0 ? (
        <div className="rounded-xl border border-border bg-gray-50 px-4 py-8 text-center text-sm text-muted-foreground">
          No recent uploads available.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="py-3 pr-4">File Name</th>
                <th className="py-3 pr-4">Uploaded By</th>
                <th className="py-3 pr-4">Upload Date</th>
                <th className="py-3 pr-4">Status</th>
                <th className="py-3 pr-4 text-right">Size</th>
                <th className="py-3 text-right">Records</th>
              </tr>
            </thead>
            <tbody>
              {uploads.map((upload) => (
                <tr key={upload.id} className="border-b border-border last:border-0">
                  <td className="py-3 pr-4 max-w-[220px] truncate">{upload.file_name}</td>
                  <td className="py-3 pr-4 text-muted-foreground">{getUploaderDisplay(upload)}</td>
                  <td className="py-3 pr-4 text-muted-foreground">{upload.upload_date}</td>
                  <td className="py-3 pr-4">
                    <span className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${getStatusClass(upload.status)}`}>
                      {upload.status}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-right text-muted-foreground">{getFileSizeDisplay(upload)}</td>
                  <td className="py-3 text-right text-muted-foreground">{upload.records.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
