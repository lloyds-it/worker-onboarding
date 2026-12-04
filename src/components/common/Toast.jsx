import React from 'react';
import { CheckCircle2, AlertTriangle, AlertCircle, Info, X } from 'lucide-react';

export const Toast = ({ toast, toasts = null, onClose }) => {
  const list = Array.isArray(toasts) && toasts.length > 0
    ? toasts
    : (toast ? [toast] : []);

  if (list.length === 0) return null;

  const icons = {
    success: <CheckCircle2 size={18} className="toast-icon-success" />,
    danger: <AlertCircle size={18} className="toast-icon-danger" />,
    warning: <AlertTriangle size={18} className="toast-icon-warning" />,
    info: <Info size={18} className="toast-icon-info" />
  };

  return (
    <div
      className="toast-stack"
      role="status"
      aria-live="polite"
      aria-atomic="false"
    >
      {list.map((item) => {
        const type = item.type || 'info';
        return (
          <div key={item.id || item.message} className={`toast-item toast-item-${type}`}>
            {icons[type] || icons.info}
            <span className="toast-message">{item.message}</span>
            {onClose && (
              <button
                type="button"
                onClick={() => onClose(item.id)}
                aria-label="Dismiss notification"
                className="toast-dismiss-btn"
              >
                <X size={15} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
};
