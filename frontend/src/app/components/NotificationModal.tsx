import { useEffect } from "react";
import { AlertCircle, CheckCircle2, AlertTriangle, Info } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";

interface NotificationModalProps {
  isOpen: boolean;
  type: "success" | "error" | "warning" | "info";
  title: string;
  message: string;
  onClose: () => void;
  autoCloseDelay?: number;
  showCloseButton?: boolean;
}

const typeConfig = {
  success: {
    icon: CheckCircle2,
    bgClass: "bg-green-50",
    borderClass: "border-green-200",
    titleClass: "text-green-900",
    messageClass: "text-green-700",
    buttonClass: "bg-green-600 hover:bg-green-700",
  },
  error: {
    icon: AlertCircle,
    bgClass: "bg-red-50",
    borderClass: "border-red-200",
    titleClass: "text-red-900",
    messageClass: "text-red-700",
    buttonClass: "bg-red-600 hover:bg-red-700",
  },
  warning: {
    icon: AlertTriangle,
    bgClass: "bg-yellow-50",
    borderClass: "border-yellow-200",
    titleClass: "text-yellow-900",
    messageClass: "text-yellow-700",
    buttonClass: "bg-yellow-600 hover:bg-yellow-700",
  },
  info: {
    icon: Info,
    bgClass: "bg-blue-50",
    borderClass: "border-blue-200",
    titleClass: "text-blue-900",
    messageClass: "text-blue-700",
    buttonClass: "bg-blue-600 hover:bg-blue-700",
  },
};

export function NotificationModal({
  isOpen,
  type,
  title,
  message,
  onClose,
  autoCloseDelay,
  showCloseButton = true,
}: NotificationModalProps) {
  const config = typeConfig[type];
  const Icon = config.icon;

  useEffect(() => {
    if (isOpen && autoCloseDelay) {
      const timer = setTimeout(onClose, autoCloseDelay);
      return () => clearTimeout(timer);
    }
  }, [isOpen, autoCloseDelay, onClose]);

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-md" showCloseButton={showCloseButton}>
        <DialogHeader className="flex flex-row items-start gap-4 space-y-0">
          <div className={`flex-shrink-0 mt-0.5`}>
            <Icon className={`h-6 w-6 ${config.titleClass}`} />
          </div>
          <div className="flex-1">
            <DialogTitle className={config.titleClass}>{title}</DialogTitle>
          </div>
        </DialogHeader>

        <div className={`rounded-lg border ${config.borderClass} ${config.bgClass} p-4 my-4`}>
          <p className={`text-sm ${config.messageClass}`}>{message}</p>
        </div>

        <div className="flex justify-end gap-3 pt-4">
          <Button onClick={onClose} className={`${config.buttonClass} text-white`}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
