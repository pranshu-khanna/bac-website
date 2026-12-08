import { useEffect, useRef, useState } from "react";

function loadSdk(clientId) {
  if (window.paypal) return Promise.resolve(window.paypal);
  const existing = document.querySelector(`script[data-paypal-sdk="${clientId}"]`);
  if (existing) {
    return new Promise((resolve, reject) => {
      existing.addEventListener("load", () => resolve(window.paypal));
      existing.addEventListener("error", () => reject(new Error("PayPal SDK failed to load")));
    });
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&currency=USD&intent=capture`;
    script.async = true;
    script.dataset.paypalSdk = clientId;
    script.onload = () => resolve(window.paypal);
    script.onerror = () => reject(new Error("PayPal SDK failed to load"));
    document.body.appendChild(script);
  });
}

/**
 * Renders PayPal Smart Payment Buttons.
 * createOrder / onApprove are async functions provided by the parent (call our API).
 */
export default function PayPalButtons({ clientId, createOrder, onApprove, onError, disabled }) {
  const hostRef = useRef(null);
  const [readyError, setReadyError] = useState(null);

  useEffect(() => {
    if (!clientId || disabled || !hostRef.current) return undefined;
    let cancelled = false;
    let buttons;

    (async () => {
      try {
        const paypal = await loadSdk(clientId);
        if (cancelled || !hostRef.current || !paypal?.Buttons) return;
        hostRef.current.innerHTML = "";
        buttons = paypal.Buttons({
          style: { layout: "vertical", shape: "rect", label: "pay" },
          createOrder: () => createOrder(),
          onApprove: async (data) => {
            await onApprove(data);
          },
          onError: (err) => {
            console.error("PayPal button error:", err);
            onError?.(err?.message || "PayPal error");
          },
        });
        if (buttons.isEligible()) {
          await buttons.render(hostRef.current);
        } else {
          setReadyError("PayPal is not available in this browser.");
        }
      } catch (err) {
        if (!cancelled) setReadyError(err.message || "Could not load PayPal.");
      }
    })();

    return () => {
      cancelled = true;
      if (hostRef.current) hostRef.current.innerHTML = "";
    };
  }, [clientId, createOrder, onApprove, onError, disabled]);

  if (!clientId) {
    return <p className="enr-register-hint">Payments are not configured (missing PayPal Client ID).</p>;
  }
  if (readyError) {
    return <p className="enr-register-error">{readyError}</p>;
  }
  return <div className="enr-paypal-host" ref={hostRef} />;
}
