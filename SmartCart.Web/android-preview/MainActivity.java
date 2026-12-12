package com.smartcart.preview;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.File;
import java.io.IOException;

public final class MainActivity extends Activity {
    private static final String SMARTCART_HOST = "10.0.2.2";
    private static final int DEFAULT_PORT = 4173;
    private static final String PORT_EXTRA = "smartcartPort";
    private static final int FILE_REQUEST = 1;
    private static final int CAMERA_REQUEST = 2;
    private static final int CAPTURE_GRANTS = Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private int smartCartPort;
    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private File captureFile;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        int requestedPort = getIntent().getIntExtra(PORT_EXTRA, DEFAULT_PORT);
        smartCartPort = requestedPort >= 1 && requestedPort <= 65535 ? requestedPort : DEFAULT_PORT;

        webView = new WebView(this);
        webView.setBackgroundColor(0xFFF3F4F6);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if ("http".equals(scheme) && SMARTCART_HOST.equals(uri.getHost()) && uri.getPort() == smartCartPort) {
                    return false;
                }
                if (request.isForMainFrame() && ("http".equals(scheme) || "https".equals(scheme))) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this, "No browser available", Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) {
                    callback.onReceiveValue(null);
                    return true;
                }
                fileCallback = callback;
                if (requestsPhotoCapture(params) && openCamera()) {
                    return true;
                }
                try {
                    startActivityForResult(params.createIntent(), FILE_REQUEST);
                } catch (ActivityNotFoundException e) {
                    fileCallback.onReceiveValue(null);
                    fileCallback = null;
                }
                return true;
            }
        });

        setContentView(webView);
        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl("http://" + SMARTCART_HOST + ":" + smartCartPort + "/");
        }
    }

    private boolean requestsPhotoCapture(WebChromeClient.FileChooserParams params) {
        if (!params.isCaptureEnabled()) return false;
        for (String type : params.getAcceptTypes()) {
            if (type.startsWith("image/")) return true;
        }
        return false;
    }

    private boolean openCamera() {
        try {
            captureFile = CameraCaptureProvider.createPhoto(this);
            Uri uri = CameraCaptureProvider.uriFor(captureFile);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                    .putExtra(MediaStore.EXTRA_OUTPUT, uri)
                    .addFlags(CAPTURE_GRANTS);
            intent.setClipData(ClipData.newRawUri("SmartCart photo", uri));
            startActivityForResult(intent, CAMERA_REQUEST);
            return true;
        } catch (IOException | ActivityNotFoundException | SecurityException e) {
            finishCapture(false);
            return false;
        }
    }

    private Uri[] finishCapture(boolean successful) {
        File file = captureFile;
        captureFile = null;
        if (file == null) return null;
        Uri uri = CameraCaptureProvider.uriFor(file);
        revokeUriPermission(uri, CAPTURE_GRANTS);
        if (successful && file.length() > 0) return new Uri[] { uri };
        file.delete();
        return null;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_REQUEST && requestCode != CAMERA_REQUEST) return;
        ValueCallback<Uri[]> callback = fileCallback;
        fileCallback = null;
        Uri[] files = requestCode == CAMERA_REQUEST
                ? finishCapture(resultCode == RESULT_OK && callback != null)
                : WebChromeClient.FileChooserParams.parseResult(resultCode, data);
        if (callback != null) {
            callback.onReceiveValue(files);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        webView.saveState(state);
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
