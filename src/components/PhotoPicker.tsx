import React, { useEffect, useState } from "react";

declare global {
  interface Window {
    google: any;
  }
}

interface PhotoPickerProps {
  accessToken: string | null;
  onPhotosSelected: (urls: string[]) => void;
}

export default function PhotoPicker({
  accessToken,
  onPhotosSelected,
}: PhotoPickerProps) {
  const [isPickerReady, setIsPickerReady] = useState(false);

  useEffect(() => {
    // Load the Google Photos Picker library
    const script = document.createElement("script");
    script.src =
      "https://unpkg.com/@googlemaps/js-api-loader@1.15.0/dist/index.min.js";
    script.async = true;
    script.onload = () => {
      // Load the Google Photos Picker from the CDN
      const pickerScript = document.createElement("script");
      pickerScript.src = "https://www.gstatic.com/picker/picker.js";
      pickerScript.onload = () => {
        if (window.google && window.google.picker) {
          setIsPickerReady(true);
        }
      };
      document.body.appendChild(pickerScript);
    };
    document.body.appendChild(script);
  }, []);

  const handleOpenPicker = () => {
    if (!window.google || !window.google.picker || !accessToken) {
      console.error("Picker not ready or no access token");
      return;
    }

    const view = new window.google.picker.View(
      window.google.picker.ViewType.PHOTOS
    );
    const picker = new window.google.picker.PickerBuilder()
      .enableFeature(window.google.picker.Feature.NAV_HIDDEN)
      .enableFeature(window.google.picker.Feature.SUPPORT_DRIVES)
      .setOAuthToken(accessToken)
      .addView(view)
      .setDeveloperKey(import.meta.env.VITE_PICKER_DEV_KEY || "")
      .setCallback((data: any) => {
        if (data.action === window.google.picker.Action.PICKED_MULTIPLE) {
          const urls = data.docs.map((doc: any) => doc.url);
          onPhotosSelected(urls);
        }
      })
      .build();

    picker.setVisible(true);
  };

  return (
    <button
      onClick={handleOpenPicker}
      disabled={!isPickerReady || !accessToken}>
      {isPickerReady && accessToken ? "Pick Photos" : "Loading..."}
    </button>
  );
}
