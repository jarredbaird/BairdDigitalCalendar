import React, { useEffect, useState } from "react";
import { fetchPhotos } from "../services/photos";

export default function PhotosPanel() {
  const [photos, setPhotos] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    fetchPhotos()
      .then((data) => {
        setPhotos(data);
        setError(null);
      })
      .catch((err) => {
        console.error(err);
        setError("Failed to load photos. Sign in with Google first.");
        setPhotos([]);
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="panel photos">
      <h2>Photos</h2>
      {loading && <p>Loading photos...</p>}
      {error && <p style={{ color: "red" }}>{error}</p>}
      {!loading && !error && photos.length === 0 && (
        <p style={{ color: "#999" }}>
          No photos found. Upload photos to Google Photos and try again.
        </p>
      )}
      <div className="grid">
        {photos.map((p, i) => (
          <img key={i} src={p} alt={`photo-${i}`} />
        ))}
      </div>
    </div>
  );
}
