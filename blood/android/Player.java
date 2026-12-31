package dev.bloodnative.tour;

import android.media.AudioAttributes;
import android.media.MediaPlayer;
import org.json.JSONArray;

/** One streaming player for the whole process, driven by the Blood app through the "player" module. */
final class Player {
    private static MediaPlayer media;
    private static boolean ready, wanted, failed;
    private static int ended;

    static synchronized String handle(String method, JSONArray args) {
        try {
        switch (method) {
            case "play": open(args.getString(0)); break;
            case "pause": wanted = false; if (ready) media.pause(); break;
            case "resume": wanted = true; if (ready) media.start(); break;
            case "seek": if (ready) media.seekTo(args.getInt(0)); break;
        }
        } catch (Exception error) {
            failed = true;
            ready = false;
            wanted = false;
        }
        return "{\"position\":" + (ready ? media.getCurrentPosition() : 0)
            + ",\"duration\":" + (ready ? media.getDuration() : 0)
            + ",\"playing\":" + wanted + ",\"ended\":" + ended + ",\"failed\":" + failed + "}";
    }

    private static void open(String url) throws Exception {
        if (media != null) media.release();
        ready = false;
        failed = false;
        wanted = true;
        media = new MediaPlayer();
        media.setAudioAttributes(new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
        media.setOnPreparedListener(m -> { synchronized (Player.class) { ready = true; if (wanted) m.start(); } });
        media.setOnCompletionListener(m -> { synchronized (Player.class) { if (ready && !failed) ended++; wanted = false; } });
        media.setOnErrorListener((m, what, extra) -> { synchronized (Player.class) { failed = true; ready = false; wanted = false; } return true; });
        media.setDataSource(url);
        media.prepareAsync();
    }
}
