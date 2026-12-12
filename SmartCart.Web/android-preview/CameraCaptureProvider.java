package com.smartcart.preview;

import android.content.ContentProvider;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;

public final class CameraCaptureProvider extends ContentProvider {
    private static final String AUTHORITY = "com.smartcart.preview.capture";
    private static final long PHOTO_MAX_AGE = 24L * 60 * 60 * 1000;
    private static final String[] PHOTO_COLUMNS = { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };

    private static File directory(Context context) {
        return new File(context.getCacheDir(), "camera-captures");
    }

    static File createPhoto(Context context) throws IOException {
        File folder = directory(context);
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("Camera cache is unavailable");
        long cutoff = System.currentTimeMillis() - PHOTO_MAX_AGE;
        File[] expired = folder.listFiles(file -> file.lastModified() < cutoff);
        if (expired != null) {
            for (File file : expired) file.delete();
        }
        return File.createTempFile("capture-", ".jpg", folder);
    }

    static Uri uriFor(File file) {
        return new Uri.Builder().scheme(ContentResolver.SCHEME_CONTENT).authority(AUTHORITY)
                .appendPath(file.getName()).build();
    }

    private File photoFor(Uri uri) {
        if (!AUTHORITY.equals(uri.getAuthority()) || uri.getPathSegments().size() != 1) return null;
        String name = uri.getLastPathSegment();
        if (name == null || !name.matches("capture-[a-zA-Z0-9-]+\\.jpg")) return null;
        File file = new File(directory(getContext()), name);
        return file.isFile() ? file : null;
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public String getType(Uri uri) {
        return "image/jpeg";
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File file = photoFor(uri);
        if (file == null) throw new FileNotFoundException("Photo is unavailable");
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode));
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String order) {
        String[] columns = projection == null ? PHOTO_COLUMNS : projection;
        MatrixCursor cursor = new MatrixCursor(columns, 1);
        File file = photoFor(uri);
        if (file != null) {
            MatrixCursor.RowBuilder row = cursor.newRow();
            row.add(OpenableColumns.DISPLAY_NAME, file.getName());
            row.add(OpenableColumns.SIZE, file.length());
        }
        return cursor;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException();
    }
}
