'use client';

import { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { SUPPLIED } from '@/config/assets';
import { generateUpiString, generateQrDataUrl } from '@/lib/qr';
import { generatePdfReceipt, receiptNumberFor } from '@/lib/pdfReceipt';
import { useBackGuard } from '@/lib/useBackGuard';
import {
  SilverTierBadge,
  GoldTierBadge,
  DiamondTierBadge,
  VipMembershipCard,
  StepTierIcon,
  StepIdIcon,
  StepPaymentIcon,
  SecurityLockBadge,
  UpiIconSvg,
} from '@/components/LuxuryIcons';

interface PackageItem {
  id: string;
  name: string;
  slug: string;
  durationDays: number;
  pricePaise: number;
  originalPricePaise?: number;
  benefits: string[];
  isFeatured?: boolean;
}

const OFFICIAL_PACKAGES: PackageItem[] = [
  {
    id: 'pkg-founding-1y',
    name: 'Regular Membership',
    slug: 'regular',
    durationDays: 365,
    pricePaise: 3000000, // ₹30,000
    benefits: [
      '1 Year Full Gym Access',
      'Italian Panatta Bio-strength Zone',
      'Complimentary Member Locker & Showers',
      'Dedicated Onboarding & Movement Screen',
    ],
  },
  {
    id: 'pkg-vip-1y',
    name: 'VIP Membership',
    slug: 'vip',
    durationDays: 365,
    pricePaise: 5500000, // ₹55,000
    originalPricePaise: 6500000, // ₹65,000
    isFeatured: true,
    benefits: [
      '1 Year Full Gym Access',
      'Limited Recovery & Wellness Suite',
      'Finnish Cedar Sauna & Steam Access',
      'Bi-monthly BMI & Body Composition Check',
      'Priority Trainer Consultation',
    ],
  },
  {
    id: 'pkg-vvip-1y',
    name: 'VVIP Membership',
    slug: 'vvip',
    durationDays: 365,
    pricePaise: 7500000, // ₹75,000
    originalPricePaise: 9000000, // ₹90,000
    benefits: [
      '1 Year Full Gym Access',
      'Unlimited Recovery & Wellness Suite',
      'Zumba & Group Fitness Unlimited',
      'Official HYROX Training Zone Access',
      'Hydrotherapy Cold Plunge & Cedar Sauna',
      'VIP Locker & Welcome Kit',
    ],
  },
];

const TIME_SLOTS = [
  '06:00 AM – 09:00 AM (Morning Prime)',
  '09:00 AM – 12:00 PM (Midday)',
  '12:00 PM – 04:00 PM (Afternoon Quiet)',
  '04:00 PM – 08:00 PM (Evening Prime)',
  '08:00 PM – 10:30 PM (Night Sessions)',
];

function formatINR(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(paise / 100);
}

function RegisterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlPkg = searchParams.get('package') || 'vip';

  // Step 1: Select Plan | Step 2: Member Details & Gmail OTP | Step 3: Payment | Step 4: Success
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);

  // Front desk gate: registration is staff-operated. No session -> staff login.
  const [staff, setStaff] = useState<{ name: string; role: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/admin/auth/me', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        if (d?.admin) {
          setStaff({ name: d.admin.name, role: d.admin.role });
          setPhoneOtpEnabled(!!d.phoneOtp);
        }
        else window.location.replace('/admin/login?next=/register');
      })
      .catch(() => {
        if (!cancelled) window.location.replace('/admin/login?next=/register');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const logout = async () => {
    await fetch('/api/v1/admin/auth/logout', { method: 'POST' }).catch(() => null);
    window.location.replace('/admin/login?next=/register');
  };

  // Session ended (8h, or logged out in another tab): back to sign-in
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      fetch('/api/v1/admin/auth/me', { cache: 'no-store' })
        .then((r) => {
          if (r.status === 401) window.location.replace('/admin/login?next=/register');
        })
        .catch(() => null);
    };
    document.addEventListener('visibilitychange', check);
    const t = setInterval(check, 120000);
    return () => {
      document.removeEventListener('visibilitychange', check);
      clearInterval(t);
    };
  }, []);

  // Browser Back stays inside registration: steps 2–3 go back one step,
  // steps 1 and 4 do nothing. Members cannot leave to the public site.
  useBackGuard({
    onBack: () => setCurrentStep((s) => (s === 2 || s === 3 ? ((s - 1) as 1 | 2) : s)),
  });

  // Package state
  const [packages, setPackages] = useState<PackageItem[]>(OFFICIAL_PACKAGES);
  const [selectedPkgId, setSelectedPkgId] = useState<string>('pkg-vip-1y');

  // Form Fields
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [gender, setGender] = useState('Prefer not to say');
  const [preferredSlot] = useState('All Hours Access');
  const [startDate, setStartDate] = useState(
    () => new Date().toISOString().split('T')[0]
  );
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  // Real-Time Gmail OTP State
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [emailVerified, setEmailVerified] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpMessage, setOtpMessage] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpTimer, setOtpTimer] = useState(0);
  const [phoneOtpEnabled, setPhoneOtpEnabled] = useState(false);
  const [phoneVerified, setPhoneVerified] = useState(false);

  // Payment Options (Strictly 2 options: Dynamic UPI QR or Offline Cash)
  const [paymentOption, setPaymentOption] = useState<'UPI' | 'CASH'>('UPI');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [upiIntentUri, setUpiIntentUri] = useState<string>('');
  const [utrNumber, setUtrNumber] = useState('');
  const [submittingPayment, setSubmittingPayment] = useState(false);

  // Errors & General UI
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState('');

  // Member Photo State & Camera (Multi-device, USB Webcam & Tablet/Phone Flip)
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraFacingMode, setCameraFacingMode] = useState<'user' | 'environment'>('user');
  const [availableCameras, setAvailableCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [isSwitchingCamera, setIsSwitchingCamera] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const currentStreamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Confirmed Registration Details
  const [confirmationData, setConfirmationData] = useState<{
    reference: string;
    memberCode: string;
    fullName: string;
    phone: string;
    email: string;
    packageName: string;
    durationDays: number;
    preferredSlot: string;
    startDate: string;
    endDate: string;
    totalAmount: number;
    planPrice?: number;
    paymentMethod: 'UPI' | 'CASH';
    paymentStatus: string;
    utrNumber?: string;
    photoUrl?: string | null;
  } | null>(null);

  const [emailSending, setEmailSending] = useState(false);
  const [emailStatus, setEmailStatus] = useState('');

  // Calculate projected End Date (1 year / 365 days)
  const projectedEndDate = useMemo(() => {
    try {
      const d = new Date(startDate || Date.now());
      d.setDate(d.getDate() + 365);
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return '365 Days From Intake';
    }
  }, [startDate]);

  // Load packages
  useEffect(() => {
    fetch('/api/v1/packages')
      .then((res) => res.json())
      .then((data) => {
        if (data.packages && data.packages.length > 0) {
          setPackages(data.packages);
          const found = data.packages.find((p: PackageItem) => p.slug === urlPkg);
          if (found) setSelectedPkgId(found.id);
        }
      })
      .catch(() => {});
  }, [urlPkg]);

  // Selected package lookup
  const selectedPackage = useMemo(() => {
    return packages.find((p) => p.id === selectedPkgId) || packages[1] || packages[0];
  }, [packages, selectedPkgId]);

  // Front desk can bill a special amount (family / discount). Empty = plan price.
  const [customAmount, setCustomAmount] = useState('');
  const [editingAmount, setEditingAmount] = useState(false);
  const [amountDraft, setAmountDraft] = useState('');
  const customRupees = customAmount ? Math.round(Number(customAmount)) : 0;
  const chargePaise = customRupees > 0 ? customRupees * 100 : selectedPackage.pricePaise;
  const isCustomPrice = customRupees > 0 && customRupees * 100 !== selectedPackage.pricePaise;
  // A different plan resets any special price
  useEffect(() => {
    setCustomAmount('');
    setEditingAmount(false);
  }, [selectedPkgId]);

  // Timer countdown for OTP resend
  useEffect(() => {
    if (otpTimer <= 0) return;
    const interval = setInterval(() => setOtpTimer((t) => t - 1), 1000);
    return () => clearInterval(interval);
  }, [otpTimer]);

  // Generate dynamic QR code whenever selected package or step changes
  useEffect(() => {
    if (currentStep === 3 && paymentOption === 'UPI' && selectedPackage) {
      const amountInr = chargePaise / 100;
      const upiUri = generateUpiString({
        vpa: '9666636563@axisbank',
        payeeName: 'VALLABHANENI',
        amountInr,
        transactionNote: `Vyomi ${selectedPackage.name}`,
      });
      setUpiIntentUri(upiUri);
      generateQrDataUrl(upiUri).then(setQrDataUrl);
    }
  }, [currentStep, paymentOption, selectedPackage, chargePaise]);

  // Member Live Camera Capture, Multi-Device (USB Webcams, USB Phones & Mobile/Tablet Flip)
  const detectCameras = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      // Exclude Windows Hello IR / infrared / depth sensors which output black frames
      const videoDevices = devices.filter(
        (d) => d.kind === 'videoinput' && !/ir\b|infrared|depth/i.test(d.label)
      );
      const list = videoDevices.length > 0 ? videoDevices : devices.filter((d) => d.kind === 'videoinput');
      setAvailableCameras(list);
      return list;
    } catch (e) {
      console.warn('Detect cameras error:', e);
      return [];
    }
  };

  const startCameraWith = async (deviceId?: string, facing?: 'user' | 'environment') => {
    setCameraError(null);
    setIsSwitchingCamera(true);

    // Stop existing camera stream before requesting next one so Windows UVC driver releases hardware lock
    if (currentStreamRef.current) {
      try {
        currentStreamRef.current.getTracks().forEach((t) => {
          try { t.stop(); } catch {}
        });
      } catch {}
      currentStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    // Windows UVC driver release delay (120ms avoids NotReadableError / Device in use)
    await new Promise((resolve) => setTimeout(resolve, 120));

    const targetFacing = facing || cameraFacingMode;
    const targetDeviceId = deviceId || selectedCameraId;

    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Camera access is not supported on this browser. Please use the Upload button.');
        setIsCameraOpen(false);
        setIsSwitchingCamera(false);
        return;
      }

      let stream: MediaStream | null = null;

      // 1. If user chose a specific camera (USB webcam / phone / external)
      if (targetDeviceId) {
        // Attempt 1A: Exact deviceId with standard 720p/480p ideal resolution
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              deviceId: { exact: targetDeviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch (e1) {
          console.warn('Exact deviceId constraint failed, attempting loose deviceId:', e1);
          // Attempt 1B: deviceId without resolution constraints (maximum hardware compatibility for phones/UVC)
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: {
                deviceId: targetDeviceId,
              },
              audio: false,
            });
          } catch (e2) {
            console.warn('Loose deviceId constraint failed:', e2);
            // Attempt 1C: deviceId as ideal
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                video: {
                  deviceId: { ideal: targetDeviceId },
                },
                audio: false,
              });
            } catch (e3) {
              console.warn('Ideal deviceId failed:', e3);
              stream = null;
            }
          }
        }

        // If targetDeviceId was specifically chosen and failed
        if (!stream) {
          const chosenCam = availableCameras.find((c) => c.deviceId === targetDeviceId);
          const camLabel = chosenCam?.label || 'selected USB webcam';
          setCameraError(
            `Could not start video stream from "${camLabel}". Please check the USB connection and ensure no other program (e.g. Windows Camera or Zoom) is using it.`
          );
          setIsSwitchingCamera(false);
          return;
        }
      }

      // 2. If no specific device requested (first time camera start)
      if (!stream) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: targetFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          // 3. Universal fallback: accepts any video feed without constraints
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }
      }

      currentStreamRef.current = stream;
      setIsCameraOpen(true);

      // Connect stream to video element
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        try {
          await videoRef.current.play();
        } catch (playErr) {
          console.warn('Video play error:', playErr);
        }
      }

      // Read active track metadata
      const activeTrack = stream.getVideoTracks()[0];
      if (activeTrack) {
        activeTrack.onended = () => {
          setCameraError('Webcam disconnected. Please check USB cable.');
        };

        const activeSettings = activeTrack.getSettings ? activeTrack.getSettings() : null;
        if (activeSettings?.deviceId) {
          setSelectedCameraId(activeSettings.deviceId);
        } else if (targetDeviceId) {
          setSelectedCameraId(targetDeviceId);
        }

        const trackLabel = activeTrack.label || '';
        if (/back|rear|environment/i.test(trackLabel)) {
          setCameraFacingMode('environment');
        } else {
          // Front camera / integrated webcam: mirror naturally to user
          setCameraFacingMode('user');
        }
      }

      // Refresh devices list so actual names appear now that permission is active
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter(
          (d) => d.kind === 'videoinput' && !/ir\b|infrared|depth/i.test(d.label)
        );
        setAvailableCameras(videoDevices.length > 0 ? videoDevices : devices.filter((d) => d.kind === 'videoinput'));
      } catch {}

    } catch (err: unknown) {
      const errorObj = err as { name?: string; message?: string };
      console.warn('Camera access error:', err);
      if (errorObj?.name === 'NotAllowedError' || errorObj?.name === 'PermissionDeniedError') {
        setCameraError('Camera permission was denied. Please allow camera permissions in your browser or click Upload File.');
      } else if (errorObj?.name === 'NotReadableError' || errorObj?.name === 'TrackStartError') {
        setCameraError('Webcam is busy or in use by another program (e.g. Windows Camera or Zoom). Close other programs and try again.');
      } else {
        setCameraError('Could not start webcam. Please ensure your USB webcam is plugged in, or click Upload File.');
      }
      setIsCameraOpen(false);
    } finally {
      setIsSwitchingCamera(false);
    }
  };

  const startCamera = async () => {
    const devices = await detectCameras();
    // Prioritize front/user camera, avoid IR / black screen sensor
    let initialId: string | undefined = selectedCameraId;
    if (!initialId && devices.length > 0) {
      const front = devices.find(
        (d) => /front|user|integrated|internal|face|webcam|rgb/i.test(d.label) && !/back|rear|environment|ir|infrared/i.test(d.label)
      );
      if (front) {
        initialId = front.deviceId;
      } else {
        const nonBack = devices.find((d) => !/back|rear|environment|ir|infrared/i.test(d.label));
        if (nonBack && nonBack.label) initialId = nonBack.deviceId;
      }
    }
    // Default to front camera orientation
    setCameraFacingMode('user');
    await startCameraWith(initialId, 'user');
  };

  const switchCamera = async () => {
    if (availableCameras.length > 1) {
      const currentIndex = availableCameras.findIndex((c) => c.deviceId === selectedCameraId);
      const nextIndex = (currentIndex + 1) % availableCameras.length;
      const nextCam = availableCameras[nextIndex];
      setSelectedCameraId(nextCam.deviceId);
      const isBack = /back|rear|environment/i.test(nextCam.label);
      const newFacing = isBack ? 'environment' : 'user';
      setCameraFacingMode(newFacing);
      await startCameraWith(nextCam.deviceId, newFacing);
    } else {
      const newFacing = cameraFacingMode === 'user' ? 'environment' : 'user';
      setCameraFacingMode(newFacing);
      await startCameraWith(undefined, newFacing);
    }
  };

  const stopCamera = () => {
    if (currentStreamRef.current) {
      try {
        currentStreamRef.current.getTracks().forEach((track) => {
          try { track.stop(); } catch {}
        });
      } catch {}
      currentStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraOpen(false);
    setIsSwitchingCamera(false);
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    try {
      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      const vWidth = video.videoWidth || 640;
      const vHeight = video.videoHeight || 480;
      const size = Math.min(vWidth, vHeight);
      canvas.width = 480;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        // Only mirror if using front/user-facing camera; keep natural for back camera or USB camera
        if (cameraFacingMode === 'user') {
          ctx.translate(480, 0);
          ctx.scale(-1, 1);
        }
        const sx = (vWidth - size) / 2;
        const sy = (vHeight - size) / 2;
        ctx.drawImage(video, sx, sy, size, size, 0, 0, 480, 480);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        setPhotoBase64(dataUrl);
      }
    } catch (e) {
      console.warn('Photo capture error:', e);
    } finally {
      stopCamera();
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setCameraError('Please select a valid image file (JPEG or PNG).');
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new window.Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const size = Math.min(img.width, img.height);
        canvas.width = 480;
        canvas.height = 480;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const sx = (img.width - size) / 2;
          const sy = (img.height - size) / 2;
          ctx.drawImage(img, sx, sy, size, size, 0, 0, 480, 480);
          setPhotoBase64(canvas.toDataURL('image/jpeg', 0.85));
          setCameraError(null);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices) return;
    const handleDeviceChange = async () => {
      try {
        const refreshed = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = refreshed.filter((d) => d.kind === 'videoinput');
        setAvailableCameras(videoDevices);
      } catch (e) {
        console.warn('Device change error:', e);
      }
    };
    navigator.mediaDevices.addEventListener?.('devicechange', handleDeviceChange);
    return () => {
      navigator.mediaDevices.removeEventListener?.('devicechange', handleDeviceChange);
      stopCamera();
    };
  }, []);

  // Phone OTP: send a 6-digit code to the member's mobile (only when switched on)
  const handleSendPhoneOtp = async () => {
    setOtpError('');
    setOtpMessage('');
    const cleanPhone = phone.replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setFormErrors((prev) => ({ ...prev, phone: 'Enter a valid 10-digit mobile number first.' }));
      return;
    }
    setOtpSending(true);
    try {
      const res = await fetch('/api/v1/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleanPhone }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        window.location.replace('/admin/login?next=/register');
        return;
      }
      if (!res.ok) {
        setOtpError(data.error?.message || 'Could not send the code. Please retry.');
        if (data.retryAfter) setOtpTimer(Number(data.retryAfter));
      } else {
        setOtpSent(true);
        setOtpCode('');
        setOtpTimer(Number(data.resendInSeconds) || 30);
        setOtpMessage(data.devOtp ? `Test code: ${data.devOtp}` : `Code sent to +91 ${cleanPhone}`);
        setFormErrors((prev) => ({ ...prev, phone: '' }));
      }
    } catch {
      setOtpError('Network error. Please retry.');
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyPhoneOtp = async () => {
    setOtpError('');
    if (otpCode.length !== 6) {
      setOtpError('Enter the 6-digit code.');
      return;
    }
    setOtpVerifying(true);
    try {
      const res = await fetch('/api/v1/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phone.replace(/\D/g, ''), code: otpCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOtpError(data.error?.message || 'Wrong code. Please retry.');
      } else {
        setPhoneVerified(true);
        setOtpSent(false);
        setOtpMessage('');
        setFormErrors((prev) => ({ ...prev, phone: '' }));
      }
    } catch {
      setOtpError('Network error. Please retry.');
    } finally {
      setOtpVerifying(false);
    }
  };

  // Validate Step 2 (Member Details)
  const handleContinueToPayment = () => {
    setGeneralError('');
    const errors: Record<string, string> = {};

    const cleanName = fullName.trim();
    if (!cleanName || cleanName.length < 3) {
      errors.fullName = 'Full legal name is required.';
    } else if (cleanName.split(/\s+/).length < 2) {
      errors.fullName = 'Please enter both first and last name (e.g. Aditya Varma).';
    }

    const cleanPhone = phone.replace(/\D/g, '');
    if (!cleanPhone || !/^[6-9]\d{9}$/.test(cleanPhone)) {
      errors.phone = 'Valid 10-digit mobile number required starting with 6, 7, 8, or 9.';
    } else if (phoneOtpEnabled && !phoneVerified) {
      errors.phone = 'Please verify the mobile number with the OTP.';
    }

    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errors.email = 'Please enter a valid email address or leave it blank.';
    }

    if (!acceptedTerms) {
      errors.terms = 'You must agree to the club membership terms.';
    }

    setFormErrors(errors);
    if (Object.keys(errors).length > 0) {
      setGeneralError('Please fix the highlighted fields.');
      return;
    }

    setCurrentStep(3);
  };

  // Handle Final Submission (Only 2 options: Online UPI QR or Offline Cash)
  const handleCompleteRegistration = async () => {
    setGeneralError('');
    if (paymentOption === 'UPI' && (!utrNumber || utrNumber.trim().length < 6)) {
      setGeneralError('Please enter the 12-digit UPI / UTR transaction reference after completing payment in PhonePe/GPay.');
      return;
    }

    setSubmittingPayment(true);
    try {
      const res = await fetch('/api/v1/registrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          packageId: selectedPackage.id,
          fullName: fullName.trim(),
          phone: phone.replace(/\D/g, ''),
          email: email.trim().toLowerCase(),
          preferredSlot,
          fitnessGoal: 'Vyomi Annual Membership',
          startDate,
          gender,
          photoBase64: photoBase64 || undefined,
          paymentMethod: paymentOption,
          utrNumber: paymentOption === 'UPI' ? utrNumber.trim() : undefined,
          customAmountInr: isCustomPrice ? customRupees : undefined,
          acceptedTerms: true,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setGeneralError(data.error?.message || 'Registration failed. Please retry.');
        setSubmittingPayment(false);
        return;
      }

      const conf = {
        reference: data.reference || data.registrationRef,
        memberCode: data.memberCode,
        fullName: fullName.trim(),
        phone: phone.replace(/\D/g, ''),
        email: email.trim().toLowerCase(),
        packageName: selectedPackage.name,
        durationDays: selectedPackage.durationDays,
        preferredSlot,
        startDate,
        endDate: data.endDate || new Date(Date.now() + 365 * 86400000).toISOString().split('T')[0],
        totalAmount: chargePaise / 100,
        planPrice: selectedPackage.pricePaise / 100,
        paymentMethod: paymentOption,
        paymentStatus: paymentOption === 'UPI' ? 'PAID' : 'PENDING_CASH_COLLECTION',
        utrNumber: paymentOption === 'UPI' ? utrNumber.trim() : undefined,
        photoUrl: data.photoUrl || photoBase64 || null,
      };

      setConfirmationData(conf);
      setCurrentStep(4);
    } catch {
      setGeneralError('An unexpected server error occurred.');
    } finally {
      setSubmittingPayment(false);
    }
  };

  // Download PDF
  const handleDownloadPdf = async () => {
    if (!confirmationData) return;
    // Logo for the receipt (served from /public, loaded only when needed)
    let logoDataUrl: string | undefined;
    try {
      const blob = await (await fetch('/img/receipt-logo.jpg')).blob();
      logoDataUrl = await new Promise<string>((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result));
        fr.onerror = reject;
        fr.readAsDataURL(blob);
      });
    } catch {
      logoDataUrl = undefined;
    }
    const doc = generatePdfReceipt({
      logoDataUrl,
      planPriceInr: confirmationData.planPrice,
      receiptNumber: receiptNumberFor(confirmationData.reference),
      reference: confirmationData.reference,
      memberCode: confirmationData.memberCode,
      clientName: confirmationData.fullName,
      phone: confirmationData.phone,
      email: confirmationData.email,
      packageName: confirmationData.packageName,
      durationDays: confirmationData.durationDays,
      timeSlot: confirmationData.preferredSlot,
      startDate: confirmationData.startDate,
      endDate: confirmationData.endDate,
      amountInr: confirmationData.totalAmount,
      paymentMethod: confirmationData.paymentMethod,
      paymentStatus: confirmationData.paymentStatus as 'PAID' | 'PENDING_CASH_COLLECTION',
      utrNumber: confirmationData.utrNumber,
      paymentDate: new Date().toISOString().slice(0, 10),
    });
    doc.save(`Vyomi_Receipt_${confirmationData.memberCode}.pdf`);
  };

  // Send Email Receipt directly via Gmail
  const handleSendEmailReceipt = async () => {
    if (!confirmationData) return;
    setEmailSending(true);
    setEmailStatus('');
    try {
      const res = await fetch(`/api/v1/registrations/${confirmationData.reference}/send-receipt`, {
        method: 'POST',
      });
      const data = await res.json();
      if (res.ok) {
        setEmailStatus(`Official Digital VIP Card & PDF receipt sent to ${confirmationData.email}`);
      } else {
        setEmailStatus(data.error?.message || 'Receipt recorded in club records.');
      }
    } catch {
      setEmailStatus('Receipt recorded in club records.');
    } finally {
      setEmailSending(false);
    }
  };

  if (!staff) {
    return (
      <div className="min-h-screen bg-[#F4F6FB] flex items-center justify-center text-sm text-[#64748B]">
        Checking front desk sign-in…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F6FB] text-[#0F172A] py-3 sm:py-4 px-3 sm:px-6 flex flex-col gap-3">
      {/* Top Brand Bar - Clean Standalone Portal */}
      <div className="max-w-5xl mx-auto w-full flex items-center justify-between">
        <div className="flex items-center gap-2.5 sm:gap-3 select-none">
          <div className="logo-shimmer relative w-11 h-12 sm:w-14 sm:h-[60px] flex-shrink-0">
            <Image
              src={SUPPLIED.logo.src}
              alt="Vyomi Fitness Club"
              fill
              className="object-contain"
              unoptimized
            />
          </div>
          <div className="flex flex-col">
            <span className="text-base sm:text-lg font-semibold tracking-[0.28em] text-[#0F172A] uppercase leading-none">
              Vyomi
            </span>
            <span className="text-[10px] sm:text-[11px] font-medium tracking-[0.32em] text-[#1E3A8A] uppercase mt-1.5 leading-none">
              Fitness Club
            </span>
          </div>
        </div>
        <div className="flex items-center gap-3 sm:gap-4">
          <div className="text-right hidden sm:block">
            <span className="text-[11px] font-medium tracking-[0.18em] text-[#1E3A8A] uppercase block">
              Patamata, Vijayawada
            </span>
            <span className="text-xs text-[#64748B]">
              {staff ? `Signed in as ${staff.name}` : 'Membership registration'}
            </span>
          </div>
          {staff && staff.role !== 'FRONT_DESK' && (
            <a
              href="/admin"
              className="hidden sm:inline-flex items-center h-9 px-3 rounded-lg text-sm text-[#1E3A8A] bg-white border border-[#C7D4F5] hover:border-[#1E3A8A] transition"
            >
              Dashboard
            </a>
          )}
          {staff && (
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-sm text-[#334155] bg-white border border-[#E2E8F0] hover:border-red-300 hover:text-red-700 transition"
            >
              <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M8 4H5a1 1 0 00-1 1v10a1 1 0 001 1h3M13 14l4-4-4-4M17 10H8" /></svg>
              Log out
            </button>
          )}
        </div>
      </div>

      {/* Main Container - High Contrast Luxury White Card on Slate Foundation */}
      <div className="max-w-5xl mx-auto w-full mt-1 sm:mt-3 lg:my-auto bg-white border border-[#E3E8F2] rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-16px_rgba(15,23,42,0.12)] p-4 sm:p-6">
        {/* Progress Step Header */}
        <div className="mb-3 sm:mb-4">
          {/* Mobile Step Badge */}
          <div className="flex sm:hidden items-center justify-between text-xs mb-1.5">
            <span className="font-semibold text-[#0F172A]">
              Step {currentStep} of 4: {['Choose plan', 'Your details', 'Payment', 'Confirmation'][currentStep - 1]}
            </span>
            <span className="text-[#1E3A8A] font-mono font-bold">
              {Math.round((currentStep / 4) * 100)}%
            </span>
          </div>

          {/* Desktop step labels with SVGs */}
          <div className="hidden sm:flex items-center justify-between text-xs font-medium text-[#475569] mb-2.5">
            <span className={`flex items-center gap-1.5 ${currentStep >= 1 ? 'text-[#0F172A]' : 'text-[#94A3B8]'}`}>
              <StepTierIcon className="w-4 h-4" />
              <span>1 · Choose plan</span>
            </span>
            <span className={`flex items-center gap-1.5 ${currentStep >= 2 ? 'text-[#0F172A]' : 'text-[#94A3B8]'}`}>
              <StepIdIcon className="w-4 h-4" />
              <span>2 · Your details</span>
            </span>
            <span className={`flex items-center gap-1.5 ${currentStep >= 3 ? 'text-[#0F172A]' : 'text-[#94A3B8]'}`}>
              <StepPaymentIcon className="w-4 h-4" />
              <span>3 · Payment</span>
            </span>
            <span className={`flex items-center gap-1.5 ${currentStep === 4 ? 'text-[#0F172A]' : 'text-[#94A3B8]'}`}>
              <SecurityLockBadge className="w-4 h-4" />
              <span>4 · Confirmation</span>
            </span>
          </div>
          <div className="w-full h-1 bg-[#E6EBF5] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#1E3A8A] rounded-full transition-all duration-500 ease-out"
              style={{ width: `${(currentStep / 4) * 100}%` }}
            />
          </div>
        </div>

        {/* Global Error Banner */}
        {generalError && (
          <div className="mb-3 p-2.5 bg-red-50 border border-red-300 rounded-xl text-xs text-red-800 font-medium flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-red-600 inline-block" />
            <span>{generalError}</span>
          </div>
        )}

        {/* ================= STEP 1: SELECT PLAN ================= */}
        {currentStep === 1 && (
          <div className="space-y-3 sm:space-y-4">
            <div className="text-center">
              <h1 className="text-lg sm:text-2xl font-semibold text-[#0F172A] tracking-tight">
                Choose your membership
              </h1>
              <p className="text-xs sm:text-sm text-[#64748B] mt-1 mx-auto">
                One year, all-inclusive · Durga Plaza, Patamata
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-3 pt-2 md:pt-1">
              {packages.map((pkg) => {
                const isSelected = selectedPkgId === pkg.id;
                return (
                  <div
                    key={pkg.id}
                    onClick={() => setSelectedPkgId(pkg.id)}
                    className={`relative cursor-pointer rounded-xl p-3.5 sm:p-5 border transition-all duration-200 flex flex-col justify-between ${
                      isSelected
                        ? 'border-[#1E3A8A] bg-[#F5F8FF] ring-1 ring-[#1E3A8A] shadow-[0_10px_28px_-14px_rgba(30,58,138,0.45)]'
                        : 'border-[#E2E8F0] bg-white hover:border-[#93A8E0] hover:-translate-y-0.5'
                    }`}
                  >
                    {pkg.isFeatured && (
                      <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 bg-[#0F172A] text-white text-[10px] font-medium px-2.5 py-0.5 rounded-full uppercase tracking-[0.14em] whitespace-nowrap">
                        Most Popular
                      </span>
                    )}

                    <div>
                      {/* Top Row: SVG Tier Emblem + Radio */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          {pkg.slug === 'founding' && <SilverTierBadge className="w-5 h-5" />}
                          {pkg.slug === 'vip' && <GoldTierBadge className="w-5 h-5" />}
                          {pkg.slug === 'vvip' && <DiamondTierBadge className="w-5 h-5" />}
                          <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.14em]">
                            1 Year
                          </span>
                        </div>
                        <div
                          className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                            isSelected
                              ? 'border-[#1E3A8A] bg-[#1E3A8A]'
                              : 'border-[#CBD5E1]'
                          }`}
                        >
                          {isSelected && <div className="w-1.5 h-1.5 bg-white rounded-full" />}
                        </div>
                      </div>

                      <h3 className="text-base font-semibold text-[#0F172A] mt-2 md:mt-3">
                        {pkg.name}
                      </h3>

                      <div className="mt-1.5">
                        <span className="text-2xl sm:text-[28px] font-semibold tracking-tight text-[#0F172A]">
                          {formatINR(pkg.pricePaise)}
                        </span>
                        {pkg.originalPricePaise && (
                          <span className="text-sm text-[#94A3B8] line-through ml-2">
                            {formatINR(pkg.originalPricePaise)}
                          </span>
                        )}
                        {pkg.originalPricePaise && pkg.originalPricePaise > pkg.pricePaise && (
                          <span className="block w-fit mt-1.5 text-[11px] font-medium text-[#1E3A8A] bg-[#EEF2FF] border border-[#C7D4F5] px-1.5 py-0.5 rounded">
                            Save {formatINR(pkg.originalPricePaise - pkg.pricePaise)}
                          </span>
                        )}
                        <span className="text-xs text-[#94A3B8] block mt-0.5">
                          per year, all-inclusive
                        </span>
                      </div>

                      <ul className={`mt-4 space-y-1.5 text-xs text-[#334155] ${isSelected ? '' : 'hidden md:block'}`}>
                        {pkg.benefits.map((b, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <span className="text-[#1E3A8A] text-[11px] mt-px">✓</span>
                            <span className="text-xs leading-snug">{b}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-5 hidden md:block">
                      <button
                        type="button"
                        className={`w-full py-2 px-3 rounded-lg text-xs font-medium transition ${
                          isSelected
                            ? 'bg-[#1E3A8A] text-white'
                            : 'bg-white text-[#0F172A] border border-[#CBD5E1] hover:border-[#0F172A]'
                        }`}
                      >
                        {isSelected ? '✓ Selected' : 'Select plan'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="sticky bottom-0 -mx-4 sm:mx-0 px-4 sm:px-0 py-3 sm:py-0 sm:pt-3 bg-white/95 backdrop-blur sm:bg-transparent sm:static flex flex-col sm:flex-row sm:items-center sm:justify-end gap-3">
              {/* Amount to charge, with a pencil to set a special price */}
              <div className="flex items-center gap-2 sm:mr-auto min-h-[44px]">
                {editingAmount ? (
                  <form
                    className="flex items-center gap-2 w-full"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const v = Math.round(Number(amountDraft));
                      if (!v || v < 1) {
                        setGeneralError('Enter an amount of at least ₹1.');
                        return;
                      }
                      if (v > 1000000) {
                        setGeneralError('Amount cannot be more than ₹10,00,000.');
                        return;
                      }
                      setGeneralError('');
                      setCustomAmount(String(v));
                      setEditingAmount(false);
                    }}
                  >
                    <div className="flex items-center h-11 rounded-xl border border-[#1E3A8A] bg-white px-3 focus-within:ring-2 focus-within:ring-[#1E3A8A]/20">
                      <span className="text-sm text-[#64748B] mr-1">₹</span>
                      <input
                        autoFocus
                        inputMode="numeric"
                        value={amountDraft}
                        onChange={(e) => setAmountDraft(e.target.value.replace(/\D/g, '').slice(0, 7))}
                        placeholder={String(selectedPackage.pricePaise / 100)}
                        aria-label="Amount to charge in rupees"
                        className="w-28 text-base font-medium text-[#0F172A] bg-transparent outline-none"
                      />
                    </div>
                    <button type="submit" className="h-11 px-4 rounded-xl text-sm font-medium text-white bg-[#1E3A8A] hover:bg-[#172F73] transition">
                      Apply
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingAmount(false)}
                      className="h-11 px-3 rounded-xl text-sm text-[#64748B] hover:text-[#0F172A] transition"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <div className="leading-tight">
                      <span className="block text-xs text-[#64748B]">Amount to charge</span>
                      <span className="text-lg font-semibold text-[#0F172A]">{formatINR(chargePaise)}</span>
                      {isCustomPrice && (
                        <span className="ml-2 text-xs text-[#64748B] line-through">{formatINR(selectedPackage.pricePaise)}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAmountDraft(String(chargePaise / 100));
                        setEditingAmount(true);
                      }}
                      aria-label="Edit amount"
                      title="Set a special price"
                      className="ml-1 inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-sm text-[#1E3A8A] border border-[#C7D4F5] bg-white hover:border-[#1E3A8A] transition"
                    >
                      <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M13.5 3.5l3 3L7 16H4v-3l9.5-9.5z" /></svg>
                      Edit
                    </button>
                    {isCustomPrice && (
                      <button
                        type="button"
                        onClick={() => setCustomAmount('')}
                        className="h-9 px-2 text-sm text-[#64748B] hover:text-red-700 transition"
                      >
                        Reset
                      </button>
                    )}
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                className="text-white bg-gradient-to-b from-[#2A4FC4] to-[#1E3A8A] hover:to-[#172F73] shadow-[0_8px_20px_-8px_rgba(30,58,138,0.65),inset_0_1px_0_rgba(255,255,255,0.18)] active:translate-y-px w-full sm:w-auto justify-center text-sm font-medium py-3 sm:py-2.5 px-6 rounded-xl transition flex items-center gap-2"
              >
                <span>Continue</span>
                <span>→</span>
              </button>
            </div>
          </div>
        )}

        {/* ================= STEP 2: MEMBER DETAILS & GMAIL OTP (2-COLUMN NO-SCROLL LAYOUT) ================= */}
        {currentStep === 2 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left 7 Columns: Form Input Fields */}
            <div className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-[#E2E8F0]">
                <div>
                  <h2 className="text-base sm:text-lg font-semibold text-[#0F172A] leading-tight">
                    Your details
                  </h2>
                  <p className="text-[11px] font-bold text-[#475569]">
                    Plan: <strong className="text-[#0F172A]">{selectedPackage.name}</strong> ({formatINR(chargePaise)}{isCustomPrice ? ' · special price' : ''})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  className="text-xs text-[#1E3A8A] font-bold hover:underline"
                >
                  Change Plan
                </button>
              </div>

              {/* Full name */}
              <div>
                <label className="block text-[13px] font-medium text-[#334155] mb-1.5">
                  Full name <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Aditya Varma"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    if (formErrors.fullName) {
                      setFormErrors((prev) => ({ ...prev, fullName: '' }));
                    }
                  }}
                  className={`w-full bg-white border border-solid rounded-lg px-3 py-2 text-sm font-normal text-[#0F172A] placeholder-[#94A3B8] focus:outline-none focus:border-[#1E3A8A] focus:ring-2 focus:ring-[#1E3A8A]/20 transition ${
                    formErrors.fullName ? 'border-red-500 bg-red-50/20' : 'border-[#CBD5E1]'
                  }`}
                />
                {formErrors.fullName && (
                  <span className="text-[11px] text-red-600 mt-0.5 block font-bold">{formErrors.fullName}</span>
                )}
              </div>

              {/* Mobile Number with Flexbox-Centered +91 (100% Centered Vertically) */}
              <div>
                <label className="block text-[13px] font-medium text-[#334155] mb-1.5">
                  Mobile number <span className="text-red-600">*</span>
                </label>
                <div
                  className={`flex items-center rounded-lg border border-solid bg-white overflow-hidden transition ${
                    formErrors.phone
                      ? 'border-red-500 bg-red-50/20'
                      : 'border-[#CBD5E1] focus-within:border-[#1E3A8A] focus-within:ring-2 focus-within:ring-[#1E3A8A]/20'
                  }`}
                >
                  <div className="flex items-center justify-center px-3.5 py-2 bg-[#F8FAFC] border-r border-[#CBD5E1] text-sm font-normal text-[#1E293B] select-none flex-shrink-0">
                    +91
                  </div>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="9876543210"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value.replace(/\D/g, ''));
                      // A changed number must be verified again
                      if (phoneVerified) setPhoneVerified(false);
                      if (otpSent) setOtpSent(false);
                      if (formErrors.phone) {
                        setFormErrors((prev) => ({ ...prev, phone: '' }));
                      }
                    }}
                    className="w-full bg-transparent px-3 py-2 text-sm font-normal text-[#0F172A] placeholder-[#94A3B8] focus:outline-none"
                  />
                  {phoneOtpEnabled &&
                    (phoneVerified ? (
                      <span className="flex items-center gap-1 px-3 text-sm text-[#1E3A8A] whitespace-nowrap">
                        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5l3.2 3L13 4.5" /></svg>
                        Verified
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSendPhoneOtp}
                        disabled={otpSending || otpTimer > 0}
                        className="h-full px-3.5 py-2 text-sm font-medium text-[#1E3A8A] border-l border-[#CBD5E1] hover:bg-[#F5F8FF] disabled:text-[#94A3B8] whitespace-nowrap transition"
                      >
                        {otpSending ? 'Sending…' : otpTimer > 0 ? `Resend ${otpTimer}s` : otpSent ? 'Resend' : 'Send OTP'}
                      </button>
                    ))}
                </div>
                {phoneOtpEnabled && otpSent && !phoneVerified && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      autoFocus
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="6-digit code"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleVerifyPhoneOtp();
                        }
                      }}
                      className="w-36 h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-base tracking-[0.3em] text-[#0F172A] placeholder:tracking-normal placeholder:text-sm placeholder-[#94A3B8] focus:outline-none focus:border-[#1E3A8A] focus:ring-2 focus:ring-[#1E3A8A]/20"
                    />
                    <button
                      type="button"
                      onClick={handleVerifyPhoneOtp}
                      disabled={otpVerifying || otpCode.length !== 6}
                      className="h-10 px-4 rounded-lg text-sm font-medium text-white bg-[#1E3A8A] hover:bg-[#172F73] disabled:opacity-50 transition"
                    >
                      {otpVerifying ? 'Checking…' : 'Verify'}
                    </button>
                    {otpMessage && <span className="text-xs text-[#64748B]">{otpMessage}</span>}
                  </div>
                )}
                {phoneOtpEnabled && otpError && (
                  <span className="text-[11px] text-red-600 mt-1 block font-medium">{otpError}</span>
                )}
                {formErrors.phone && (
                  <span className="text-[11px] text-red-600 mt-0.5 block font-bold">{formErrors.phone}</span>
                )}
              </div>

              {/* Email (for the receipt) */}
              <div>
                <label className="block text-[13px] font-medium text-[#334155] mb-1.5">
                  Email address <span className="font-normal text-[#94A3B8]">(Optional) · for digital receipt</span>
                </label>
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="e.g. aditya@gmail.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (formErrors.email) setFormErrors((prev) => ({ ...prev, email: '' }));
                  }}
                  className={`w-full bg-white border border-solid rounded-lg px-3 py-2 text-sm font-normal text-[#0F172A] placeholder-[#94A3B8] focus:outline-none focus:border-[#1E3A8A] focus:ring-2 focus:ring-[#1E3A8A]/20 transition ${
                    formErrors.email ? 'border-red-500 bg-red-50/20' : 'border-[#CBD5E1]'
                  }`}
                />
                {formErrors.email && (
                  <span className="text-[11px] text-red-600 mt-0.5 block font-medium">{formErrors.email}</span>
                )}
              </div>

              {/* Member Photo Capture (Live Webcam & Biometric ID) */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[13px] font-medium text-[#334155]">
                    Member Photo <span className="font-normal text-[#94A3B8]">(Optional)</span>
                    <span className="font-normal text-[#64748B]"> · biometric entry & ID card</span>
                  </label>
                  {photoBase64 && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                      <svg viewBox="0 0 16 16" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5l3.2 3L13 4.5" /></svg>
                      Photo captured
                    </span>
                  )}
                </div>

                {isCameraOpen ? (
                  <div className="rounded-xl border border-[#CBD5E1] bg-[#0F172A] p-3 text-center space-y-3">
                    <div className="relative mx-auto w-44 h-44 sm:w-52 sm:h-52 rounded-xl overflow-hidden bg-black ring-2 ring-[#1E3A8A] shadow-inner">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className={`w-full h-full object-cover ${cameraFacingMode === 'user' ? 'transform -scale-x-100' : ''}`}
                      />
                      <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                        <div className="w-32 h-40 rounded-[50%] border-2 border-dashed border-white/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
                      </div>

                      {/* Connecting / Switching Spinner */}
                      {isSwitchingCamera && (
                        <div className="absolute inset-0 z-20 bg-black/80 backdrop-blur-[2px] flex flex-col items-center justify-center p-3 text-center">
                          <div className="w-6 h-6 border-2 border-white/30 border-t-white rounded-full animate-spin mb-2" />
                          <span className="text-xs text-white font-medium">Connecting camera...</span>
                        </div>
                      )}

                      {/* Flip Camera button (for Tablets, Phones & Multi-Camera systems) */}
                      <button
                        type="button"
                        disabled={isSwitchingCamera}
                        onClick={switchCamera}
                        title="Flip Camera (Front / Back / USB Webcam)"
                        className="absolute top-2 right-2 z-10 inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-medium text-white bg-black/60 hover:bg-black/80 backdrop-blur-xs border border-white/20 transition shadow-sm disabled:opacity-50"
                      >
                        <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                        </svg>
                        <span>Flip</span>
                      </button>

                      {/* Active Camera Mode Tag */}
                      <span className="absolute bottom-2 left-2 z-10 text-[10px] font-medium text-white/90 bg-black/60 px-2 py-0.5 rounded backdrop-blur-xs">
                        {cameraFacingMode === 'user' ? 'Front camera' : 'Back / USB'}
                      </span>
                    </div>

                    {/* Camera selector if multiple cameras are connected (e.g. USB webcam + built-in) */}
                    {availableCameras.length > 1 && (
                      <div className="flex items-center justify-center gap-1.5 text-xs text-[#94A3B8]">
                        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 text-[#CBD5E1]" fill="none" stroke="currentColor" strokeWidth="1.8">
                          <path d="M2.5 5.5h2l1-1.5h5l1 1.5h2a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z" />
                        </svg>
                        <select
                          value={selectedCameraId}
                          disabled={isSwitchingCamera}
                          onChange={(e) => {
                            const devId = e.target.value;
                            setSelectedCameraId(devId);
                            const cam = availableCameras.find((c) => c.deviceId === devId);
                            const isBack = cam && /back|rear|environment/i.test(cam.label);
                            const facing = isBack ? 'environment' : 'user';
                            setCameraFacingMode(facing);
                            startCameraWith(devId, facing);
                          }}
                          className="bg-[#1E293B] border border-white/20 text-[#E2E8F0] text-xs rounded-lg px-2.5 py-1 focus:outline-none max-w-[220px] truncate disabled:opacity-50"
                        >
                          {availableCameras.map((cam, idx) => (
                            <option key={cam.deviceId || idx} value={cam.deviceId}>
                              {cam.label || `Webcam ${idx + 1}`}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={isSwitchingCamera}
                          onClick={async () => {
                            const devs = await detectCameras();
                            if (devs.length > 0) {
                              setCameraError(null);
                            }
                          }}
                          title="Re-scan connected USB webcams"
                          className="inline-flex items-center gap-1 h-6 px-2 rounded-md text-[10px] font-medium text-slate-200 hover:text-white bg-white/10 hover:bg-white/20 transition disabled:opacity-50"
                        >
                          <svg viewBox="0 0 16 16" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M2 8a6 6 0 1 1 10.2 4.2M14 8h-4m0 0V4" />
                          </svg>
                          <span>Re-scan</span>
                        </button>
                      </div>
                    )}

                    <p className="text-[11px] text-[#94A3B8]">
                      Center member&apos;s face in the oval frame and click Snap Photo.
                    </p>

                    <div className="flex items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isSwitchingCamera}
                        onClick={capturePhoto}
                        className="inline-flex items-center gap-2 h-9 px-4 rounded-xl text-xs sm:text-sm font-medium text-white bg-gradient-to-b from-[#2A4FC4] to-[#1E3A8A] hover:to-[#172F73] shadow-[0_4px_12px_-4px_rgba(30,58,138,0.65)] active:translate-y-px transition disabled:opacity-50"
                      >
                        <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="10" cy="10" r="6" />
                          <circle cx="10" cy="10" r="2" fill="currentColor" />
                        </svg>
                        <span>Snap Photo</span>
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="h-9 px-3.5 rounded-xl text-xs sm:text-sm font-medium text-[#E2E8F0] hover:text-white bg-white/10 hover:bg-white/20 transition"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : photoBase64 ? (
                  <div className="flex items-center gap-3.5 p-3 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC]">
                    <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden ring-2 ring-[#1E3A8A] border border-[#CBD5E1] flex-shrink-0 bg-white">
                      <img
                        src={photoBase64}
                        alt="Captured member"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-[13px] font-medium text-[#0F172A] truncate">
                        {fullName ? `${fullName}'s Photo` : 'Member Profile Photo'}
                      </p>
                      <p className="text-[11px] text-[#64748B] mt-0.5">
                        Saved for biometric verification & membership profile.
                      </p>
                      <div className="flex items-center gap-3 mt-2">
                        <button
                          type="button"
                          onClick={startCamera}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E3A8A] hover:underline"
                        >
                          <svg viewBox="0 0 16 16" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M2 8a6 6 0 1 1 10.2 4.2M14 8h-4m0 0V4" />
                          </svg>
                          <span>Retake photo</span>
                        </button>
                        <span className="text-[#CBD5E1]">·</span>
                        <button
                          type="button"
                          onClick={() => setPhotoBase64(null)}
                          className="text-xs font-medium text-red-600 hover:text-red-700 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] flex flex-col sm:flex-row items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-[#EEF2FF] text-[#1E3A8A] flex items-center justify-center flex-shrink-0 border border-[#C7D4F5]">
                        <svg viewBox="0 0 20 20" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 7h2.5l1.5-2h4l1.5 2H16a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z" />
                          <circle cx="10" cy="12" r="3" />
                        </svg>
                      </div>
                      <div>
                        <p className="text-xs sm:text-[13px] font-medium text-[#0F172A]">
                          Live Member Photo Capture
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          Supports USB webcams & built-in cameras · Instant KYC snap
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                      <button
                        type="button"
                        onClick={startCamera}
                        className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-medium text-white bg-gradient-to-b from-[#2A4FC4] to-[#1E3A8A] hover:to-[#172F73] shadow-xs active:translate-y-px transition whitespace-nowrap"
                      >
                        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="8" cy="8" r="3" />
                          <path d="M2.5 5.5h2l1-1.5h5l1 1.5h2a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z" />
                        </svg>
                        <span>Open Camera</span>
                      </button>

                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleFileUpload}
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 h-8 px-3 rounded-lg text-xs font-medium text-[#334155] bg-white border border-[#CBD5E1] hover:border-[#1E3A8A] hover:bg-[#F5F8FF] transition whitespace-nowrap"
                      >
                        <svg viewBox="0 0 16 16" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M2 11l3-3 3 3 5-5 1 1" />
                          <rect x="2" y="2" width="12" height="12" rx="2" />
                        </svg>
                        <span>Upload File</span>
                      </button>
                    </div>
                  </div>
                )}

                {cameraError && (
                  <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-300 rounded-lg p-2.5 mt-2 font-medium whitespace-pre-line leading-relaxed shadow-xs flex items-start gap-2">
                    <svg viewBox="0 0 16 16" className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="8" cy="8" r="7" />
                      <path d="M8 4.5v4m0 3h.01" />
                    </svg>
                    <div className="flex-1">{cameraError}</div>
                  </div>
                )}
              </div>

              {/* Start Date */}
              <div>
                <label className="block text-[13px] font-medium text-[#334155] mb-1.5">
                  Start Date <span className="text-red-600">*</span>
                </label>
                <input
                  type="date"
                  value={startDate}
                  min={new Date().toISOString().split('T')[0]}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full bg-white border border-solid border-[#CBD5E1] rounded-lg px-3 py-2 text-sm font-normal text-[#0F172A] focus:outline-none focus:border-[#1E3A8A] transition"
                />
              </div>

              {/* Gender Preference & Terms Agreement */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                <div>
                  <label className="block text-[13px] font-medium text-[#334155] mb-1.5">
                    Gender Preference
                  </label>
                  <div role="radiogroup" aria-label="Gender" className="flex flex-wrap gap-2">
                    {['Male', 'Female', 'Prefer not to say'].map((g) => {
                      const on = gender === g;
                      return (
                        <button
                          key={g}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => setGender(g)}
                          className={`inline-flex items-center gap-2 h-9 px-3 rounded-full border text-sm transition ${
                            on
                              ? 'border-[#1E3A8A] bg-[#EEF2FF] text-[#1E3A8A]'
                              : 'border-[#E2E8F0] bg-white text-[#475569] hover:border-[#94A3B8]'
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                              on ? 'border-[#1E3A8A]' : 'border-[#CBD5E1] bg-white'
                            }`}
                          >
                            {on && <span className="w-2 h-2 rounded-full bg-[#1E3A8A]" />}
                          </span>
                          {g}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="pt-1">
                <label className="flex items-start gap-2 cursor-pointer text-[11px] font-medium text-[#1E293B]">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="peer mt-0.5 w-[18px] h-[18px] flex-shrink-0 appearance-none rounded-[5px] border border-[#CBD5E1] bg-white checked:bg-[#1E3A8A] checked:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/25 cursor-pointer bg-center bg-no-repeat checked:bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 16 16%22><path d=%22M3.5 8.5l3 3 6-6.5%22 fill=%22none%22 stroke=%22white%22 stroke-width=%222.2%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22/></svg>')]"
                  />
                  <span>
                    I agree to the Vyomi Fitness Club membership code of conduct, health waiver, and biometric entry rules.
                  </span>
                </label>
                {formErrors.terms && (
                  <span className="text-[11px] text-red-600 mt-0.5 block font-bold">{formErrors.terms}</span>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-between pt-3 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  className="text-xs font-bold text-[#475569] hover:text-[#0F172A] py-1.5 px-2 transition"
                >
                  ← Back
                </button>
                <button
                  type="button"
                  onClick={handleContinueToPayment}
                  className="text-white bg-gradient-to-b from-[#2A4FC4] to-[#1E3A8A] hover:to-[#172F73] shadow-[0_8px_20px_-8px_rgba(30,58,138,0.65),inset_0_1px_0_rgba(255,255,255,0.18)] active:translate-y-px text-xs sm:text-sm font-medium py-2 px-5 rounded-xl transition flex items-center gap-1.5"
                >
                  <span>Proceed to Payment</span>
                  <span>→</span>
                </button>
              </div>
            </div>

            {/* Right 5 Columns: Live Interactive VIP Membership Card Preview */}
            <div className="lg:col-span-5 space-y-3">
              <div className="bg-[#F4F6FB] rounded-2xl p-3 border border-[#E3E8F2]">
                <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-[11px] font-medium text-[#64748B] uppercase tracking-[0.14em]">
                    Card preview
                  </span>
                  {photoBase64 && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Photo attached
                    </span>
                  )}
                </div>
                <VipMembershipCard
                  clientName={fullName}
                  packageName={selectedPackage.name}
                  durationDays={selectedPackage.durationDays}
                  memberCode={`VYO · 2026 · ${selectedPackage.name.replace(/\s*membership\s*/i, '').trim().toUpperCase()}`}
                  endDate={projectedEndDate}
                />
                <div className="mt-3 p-3 bg-white border border-[#E3E8F2] rounded-xl text-[11px] text-[#64748B] space-y-1">
                  <div className="flex justify-between font-semibold text-sm text-[#0F172A]">
                    <span>{selectedPackage.name}</span>
                    <span className="text-[#0F172A]">{formatINR(chargePaise)}</span>
                  </div>
                  <p className="text-xs text-[#64748B]">
                    Biometric access at Durga Plaza, Patamata. Valid for 365 days from the start date.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= STEP 3: PAYMENT (STRICTLY 2 OPTIONS) ================= */}
        {currentStep === 3 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#E2E8F0]">
              <div>
                <h2 className="text-base sm:text-lg font-semibold text-[#0F172A] leading-tight">
                  Select Payment Option
                </h2>
                <p className="text-[11px] font-bold text-[#475569]">
                  Payable for {selectedPackage.name}:{' '}
                  <strong className="text-sm font-semibold text-[#0F172A]">
                    {formatINR(chargePaise)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                className="text-xs text-[#1E3A8A] font-bold hover:underline"
              >
                Edit Info
              </button>
            </div>

            {/* Membership Tier Buttons (Regular / VIP / VVIP) beside amount & payment option */}
            <div className="p-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#1E3A8A] uppercase tracking-wider">
                  Select Membership Tier
                </span>
                <span className="text-[11px] text-[#64748B]">
                  1 Year Access · Tap to switch
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {packages.map((pkg) => {
                  const isSelected = selectedPkgId === pkg.id;
                  const tierLabel =
                    pkg.slug === 'regular' || pkg.id === 'pkg-founding-1y'
                      ? 'Regular'
                      : pkg.slug === 'vip' || pkg.id === 'pkg-vip-1y'
                      ? 'VIP'
                      : 'VVIP';
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => setSelectedPkgId(pkg.id)}
                      className={`py-2 px-2 sm:px-3 rounded-lg border text-center transition ${
                        isSelected
                          ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white shadow-sm ring-2 ring-[#1E3A8A]/25'
                          : 'border-[#CBD5E1] bg-white text-[#334155] hover:border-[#1E3A8A]/60 hover:bg-[#F5F8FF]'
                      }`}
                    >
                      <div className="flex items-center justify-center gap-1">
                        <span className="text-xs sm:text-sm font-semibold truncate">
                          {tierLabel}
                        </span>
                      </div>
                      <div
                        className={`text-xs sm:text-[13px] font-bold mt-0.5 ${
                          isSelected ? 'text-white' : 'text-[#0F172A]'
                        }`}
                      >
                        {formatINR(pkg.pricePaise)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Strictly Two Payment Options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPaymentOption('UPI')}
                className={`p-3 rounded-xl border border-solid text-left transition ${
                  paymentOption === 'UPI'
                    ? 'border-[#1E3A8A] bg-[#F5F8FF] ring-2 ring-[#1E3A8A]/30 shadow-sm'
                    : 'border-[#CBD5E1] bg-white hover:border-[#1E3A8A]/60'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1.5">
                    <UpiIconSvg className="w-6 h-3.5" />
                    <span className="text-xs font-semibold text-[#0F172A]">
                      Online Payment (UPI QR)
                    </span>
                  </div>
                  <span className="text-[11px] bg-[#EEF2FF] text-[#1E3A8A] border border-[#C7D4F5] font-medium px-1.5 py-0.5 rounded">
                    Instant
                  </span>
                </div>
                <p className="text-[11px] font-medium text-[#475569]">
                  Scan in PhonePe / GPay / Paytm. Amount locks automatically.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setPaymentOption('CASH')}
                className={`p-3 rounded-xl border border-solid text-left transition ${
                  paymentOption === 'CASH'
                    ? 'border-[#1E3A8A] bg-[#F5F8FF] ring-2 ring-[#1E3A8A]/30 shadow-sm'
                    : 'border-[#CBD5E1] bg-white hover:border-[#1E3A8A]/60'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-[#0F172A]">
                    Offline Cash (Front Desk)
                  </span>
                  <span className="text-[11px] bg-amber-100 text-amber-900 border border-amber-300 font-semibold px-1.5 py-0.5 rounded">
                    Front Desk
                  </span>
                </div>
                <p className="text-[11px] font-medium text-[#475569]">
                  Reserve now and pay cash at the front desk.
                </p>
              </button>
            </div>

            {/* OPTION 1 CONTENT: Dynamic QR Code */}
            {paymentOption === 'UPI' && (
              <div className="p-3.5 sm:p-4 bg-[#F8FAFC] border border-solid border-[#CBD5E1] rounded-xl space-y-3">
                <div className="text-center">
                  <span className="text-[11px] font-semibold text-[#1E3A8A] uppercase tracking-wider block">
                    Official Merchant Dynamic QR Code
                  </span>
                  <p className="text-[11px] font-bold text-[#475569]">
                    Payee: <strong className="text-[#0F172A]">VALLABHANENI</strong> (9666636563@axisbank)
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-4 py-1">
                  {/* Dynamic QR Display */}
                  <div className="p-3 bg-white border border-solid border-[#CBD5E1] rounded-xl shadow-sm text-center flex-shrink-0">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt="Vyomi UPI QR Code"
                        className="w-40 h-40 sm:w-44 sm:h-44 mx-auto rounded-lg"
                      />
                    ) : (
                      <div className="w-40 h-40 sm:w-44 sm:h-44 flex items-center justify-center text-xs text-[#64748B] font-semibold">
                        Generating Dynamic QR...
                      </div>
                    )}
                    <span className="text-[11px] font-semibold text-[#0F172A] block mt-1.5 bg-[#F5F8FF] py-0.5 px-2 rounded border border-[#C7D4F5]">
                      Amount Locked: {formatINR(chargePaise)}
                    </span>
                  </div>

                  {/* Instructions */}
                  <div className="space-y-2 max-w-sm text-xs text-[#1E293B]">
                    <div className="p-3 bg-white border border-solid border-[#CBD5E1] rounded-xl space-y-1">
                      <p className="font-semibold text-[#0F172A] text-xs">How to pay:</p>
                      <p className="text-[11px]">1. Open PhonePe, Google Pay, or Paytm.</p>
                      <p className="text-[11px]">2. Scan this QR code.</p>
                      <p className="text-[#1E3A8A] font-bold text-[11px]">
                        3. The amount of {formatINR(chargePaise)} locks automatically in your UPI app.
                      </p>
                      <p className="text-[11px]">4. Complete payment and enter the 12-digit UTR reference below.</p>
                    </div>

                    {upiIntentUri && (
                      <a
                        href={upiIntentUri}
                        className="sm:hidden block w-full py-2 bg-[#0F172A] text-white text-center rounded-lg font-bold text-xs shadow-sm"
                      >
                        Tap to Pay directly via UPI App
                      </a>
                    )}
                  </div>
                </div>

                {/* UTR Input */}
                <div className="pt-2 border-t border-[#E2E8F0]">
                  <label className="block text-xs font-bold text-[#0F172A] mb-1">
                    Enter 12-digit UPI / UTR Transaction ID <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 432109876543 (from PhonePe / GPay receipt)"
                    value={utrNumber}
                    onChange={(e) => setUtrNumber(e.target.value.trim())}
                    className="w-full bg-white border border-solid border-[#CBD5E1] rounded-lg px-3 py-2 text-xs font-bold text-[#0F172A] placeholder-[#94A3B8] focus:outline-none focus:border-[#1E3A8A]"
                  />
                  <span className="text-[11px] font-medium text-[#475569] mt-0.5 block">
                    Your enrollment will be verified against this transaction reference.
                  </span>
                </div>
              </div>
            )}

            {/* OPTION 2 CONTENT: Offline Cash */}
            {paymentOption === 'CASH' && (
              <div className="p-4 bg-white border border-solid border-[#CBD5E1] rounded-xl space-y-2.5 text-xs text-[#1E293B]">
                <h4 className="font-semibold text-sm text-[#0F172A]">
                  Pay Cash at Club Front Desk
                </h4>
                <p className="font-medium text-[#475569]">
                  You can register now to reserve your membership slot and preferred training hours.
                </p>
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-950 space-y-1">
                  <p className="font-semibold text-xs">Desk Payment Note:</p>
                  <p className="font-medium text-[11px]">
                    Amount of <strong className="font-semibold">{formatINR(chargePaise)}</strong> will be collected in cash at the Vyomi Fitness Club front desk (4th Floor, Durga Plaza, Patamata) prior to collecting your biometric wristband.
                  </p>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                className="text-xs font-bold text-[#475569] hover:text-[#0F172A] py-1.5 px-2 transition"
              >
                ← Back to Intake
              </button>
              <button
                type="button"
                disabled={submittingPayment}
                onClick={handleCompleteRegistration}
                className="text-white bg-gradient-to-b from-[#2A4FC4] to-[#1E3A8A] hover:to-[#172F73] shadow-[0_8px_20px_-8px_rgba(30,58,138,0.65),inset_0_1px_0_rgba(255,255,255,0.18)] active:translate-y-px text-xs sm:text-sm font-medium py-2 px-6 rounded-xl transition flex items-center gap-1.5 disabled:opacity-50"
              >
                {submittingPayment ? (
                  <span>Processing Enrollment...</span>
                ) : (
                  <>
                    <span>
                      {paymentOption === 'UPI' ? 'Verify & Confirm Enrollment' : 'Confirm Cash Enrollment'}
                    </span>
                    <span>✓</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* ================= STEP 4: CONFIRMATION & PDF RECEIPT ================= */}
        {currentStep === 4 && confirmationData && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-10 items-center py-1">
            {/* Card */}
            <div className="order-2 lg:order-1 w-full max-w-md mx-auto">
              <VipMembershipCard
                clientName={confirmationData.fullName}
                packageName={confirmationData.packageName}
                durationDays={confirmationData.durationDays}
                memberCode={confirmationData.memberCode}
                endDate={confirmationData.endDate}
              />
            </div>

            {/* Details + actions */}
            <div className="order-1 lg:order-2 space-y-5 text-center lg:text-left">
              <div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.16em] text-[#1E3A8A] bg-[#EEF2FF] border border-[#C7D4F5] px-2.5 py-1 rounded-full">
                  <svg viewBox="0 0 16 16" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5l3.2 3L13 4.5" /></svg>
                  {confirmationData.paymentMethod === 'UPI' ? 'Membership active' : 'Reserved · pay at front desk'}
                </span>

                <div className="flex items-center gap-3.5 mt-3 justify-center lg:justify-start">
                  {(photoBase64 || confirmationData.photoUrl) && (
                    <img
                      src={photoBase64 || confirmationData.photoUrl || ''}
                      alt={confirmationData.fullName}
                      className="w-14 h-14 rounded-2xl object-cover ring-2 ring-[#1E3A8A] border-2 border-white shadow-sm flex-shrink-0"
                      onError={(e) => {
                        if (photoBase64 && e.currentTarget.src !== photoBase64) {
                          e.currentTarget.src = photoBase64;
                        }
                      }}
                    />
                  )}
                  <div className="text-left">
                    <h2 className="text-2xl sm:text-[28px] font-semibold text-[#0F172A] tracking-tight">
                      Welcome to Vyomi, {String(confirmationData.fullName || '').split(' ')[0]}.
                    </h2>
                    <p className="text-xs font-mono font-medium text-[#1E3A8A]">
                      {confirmationData.memberCode}
                    </p>
                  </div>
                </div>

                <p className="text-sm text-[#64748B] mt-2 max-w-md mx-auto lg:mx-0">
                  {confirmationData.paymentMethod === 'UPI'
                    ? 'Your membership is confirmed. Show your member ID at the front desk to collect your access band.'
                    : `Your spot is reserved. Pay ${formatINR(confirmationData.totalAmount * 100)} in cash at the front desk to activate it.`}
                </p>
              </div>

              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-left rounded-2xl border border-[#E3E8F2] bg-[#F8FAFE] p-4 sm:p-5">
                {[
                  ['Member ID', confirmationData.memberCode, true],
                  ['Plan', confirmationData.packageName, false],
                  ['Amount', formatINR(confirmationData.totalAmount * 100), false],
                  ['Valid until', confirmationData.endDate || '1 year from start', false],
                  ['Phone', `+91 ${confirmationData.phone}`, false],
                  ['Access', 'All Hours Access', false],
                  ['Biometrics', (confirmationData.photoUrl || photoBase64) ? '✓ Photo on record' : 'Pending at front desk', false],
                ].map(([label, value, mono]) => (
                  <div key={String(label)} className="min-w-0">
                    <dt className="text-[11px] text-[#64748B]">{label}</dt>
                    <dd className={`text-sm text-[#0F172A] font-medium mt-0.5 truncate ${mono ? 'font-mono tracking-wide text-[#1E3A8A]' : ''}`}>
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="flex flex-col sm:flex-row gap-2.5 justify-center lg:justify-start">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl text-sm font-medium transition text-white bg-gradient-to-b from-[#2A4FC4] to-[#1E3A8A] hover:to-[#172F73] shadow-[0_8px_20px_-8px_rgba(30,58,138,0.65),inset_0_1px_0_rgba(255,255,255,0.18)] active:translate-y-px"
                >
                  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M10 3v10m0 0l-4-4m4 4l4-4M4 16h12" /></svg>
                  Download receipt
                </button>
                <button
                  type="button"
                  disabled={emailSending}
                  onClick={handleSendEmailReceipt}
                  className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl text-sm font-medium text-[#1E3A8A] bg-white border border-[#C7D4F5] hover:border-[#1E3A8A] hover:bg-[#F5F8FF] transition disabled:opacity-60"
                >
                  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="14" height="10" rx="2" /><path d="M3.5 6l6.5 5 6.5-5" /></svg>
                  {emailSending ? 'Sending…' : 'Email receipt'}
                </button>
              </div>

              {emailStatus && <p className="text-xs text-[#475569]">{emailStatus}</p>}

              <button
                type="button"
                onClick={() => {
                  setConfirmationData(null);
                  setFullName('');
                  setPhone('');
                  setEmail('');
                  setPhotoBase64(null);
                  stopCamera();
                  setEmailVerified(false);
                  setPhoneVerified(false);
                  setOtpSent(false);
                  setOtpCode('');
                  setUtrNumber('');
                  setAcceptedTerms(false);
                  setPaymentOption('UPI');
                  setEmailStatus('');
                  setCurrentStep(1);
                }}
                className="text-sm text-[#64748B] hover:text-[#1E3A8A] transition"
              >
                ← Back to Membership Registration
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-xs font-bold text-[#334155]">
          Loading Vyomi Membership Intake...
        </div>
      }
    >
      <RegisterContent />
    </Suspense>
  );
}
