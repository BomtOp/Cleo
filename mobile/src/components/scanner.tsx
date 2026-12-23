import { INK } from '@cleo/shared';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef } from 'react';
import { Vibration, View } from 'react-native';

/** Reads ticket QR codes. The same code isn't sent twice in a row while it's still in view. */
export function Scanner({ found, fail }: { found: (code: string) => void; fail: (why: string) => void }) {
  const [allowed, ask] = useCameraPermissions();
  const last = useRef('');
  const on = useRef(fail);
  on.current = fail;
  useEffect(() => {
    if (!allowed || allowed.granted) return;
    if (allowed.canAskAgain) ask().then((r) => { if (!r.granted) on.current("Can't open the camera. You can still type the code."); });
    else on.current("Allow the camera for Cleo in your phone's settings, or type the code.");
  }, [allowed, ask]);
  return <View style={{ aspectRatio: 1, borderWidth: 3.5, borderColor: INK, borderRadius: 22, overflow: 'hidden', backgroundColor: INK }}>
    {allowed?.granted && <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => { if (data === last.current) return; last.current = data; Vibration.vibrate(60); found(data); }} onMountError={() => fail("Can't open the camera. You can still type the code.")} />}
  </View>;
}
