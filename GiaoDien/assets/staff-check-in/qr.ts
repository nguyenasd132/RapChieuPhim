namespace StaffCheckIn {
  export interface QrScannerOptions {
    camera: HTMLButtonElement;
    video: HTMLVideoElement;
    onDecoded: (code: string) => void;
    onReport: (text: string, tone?: 'success' | 'error' | 'neutral') => void;
    onError: (error: unknown) => void;
    onBeforeStart: () => void;
  }

  export function createQrScanner(options: QrScannerOptions) {
    const decoder = (window as Window & { jsQR?: Decode }).jsQR;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    let stream: MediaStream | null = null;
    let cameraRequest = 0;
    let nextFrame: number | undefined;

    function readQr(source: CanvasImageSource, width: number, height: number) {
      if (!decoder || !context) throw new Error('Trình đọc QR chưa sẵn sàng. Bạn có thể nhập mã vé.');
      const scale = Math.min(1, 1280 / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      return decoder(pixels.data, canvas.width, canvas.height)?.data.trim();
    }

    function stopCamera() {
      cameraRequest++;
      window.clearTimeout(nextFrame);
      stream?.getTracks().forEach(track => track.stop());
      stream = null;
      options.video.srcObject = null;
      options.video.hidden = true;
      options.camera.disabled = false;
      options.camera.textContent = 'Mở camera';
    }

    function scanFrame() {
      if (!stream) return;
      try {
        const code = options.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          readQr(options.video, options.video.videoWidth, options.video.videoHeight);
        if (code) {
          stopCamera();
          options.onDecoded(code);
          return;
        }
        nextFrame = window.setTimeout(scanFrame, 150);
      } catch (error) {
        stopCamera();
        options.onError(error);
      }
    }

    async function toggleCamera() {
      if (stream) {
        stopCamera();
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia || !decoder || !context) {
        options.onReport('Camera chưa sẵn sàng. Dùng ảnh QR hoặc nhập mã vé.', 'error');
        return;
      }
      options.onBeforeStart();
      const request = ++cameraRequest;
      options.camera.disabled = true;
      try {
        const media = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false
        });
        if (request !== cameraRequest) {
          media.getTracks().forEach(track => track.stop());
          return;
        }
        stream = media;
        options.video.srcObject = media;
        options.video.hidden = false;
        options.camera.disabled = false;
        options.camera.textContent = 'Tắt camera';
        options.onReport('Đưa mã QR vào khung hình.');
        scanFrame();
      } catch {
        if (request !== cameraRequest) return;
        stopCamera();
        options.onReport('Không mở được camera. Kiểm tra quyền camera hoặc dùng ảnh QR.', 'error');
      }
    }

    return { readQr, stopCamera, toggleCamera };
  }
}
