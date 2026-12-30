package de.amoplex.kartei;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.ServerPath;
import java.io.File;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(KarteiFilesPlugin.class);
        registerPlugin(KarteiUpdatesPlugin.class);
        File folder = KarteiUpdatesPlugin.startFolder(this);
        if (folder != null) {
            bridgeBuilder.setServerPath(new ServerPath(ServerPath.PathType.BASE_PATH, folder.getPath()));
        }
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
