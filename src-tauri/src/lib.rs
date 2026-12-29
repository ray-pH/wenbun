// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg(target_os = "android")]
mod android_settings {
    use tauri::{
        plugin::{Builder, PluginHandle, TauriPlugin},
        Manager, Runtime,
    };

    pub struct AndroidSettings<R: Runtime>(PluginHandle<R>);

    pub fn init<R: Runtime>() -> TauriPlugin<R> {
        Builder::new("wenbun-android-settings")
            .setup(|app, api| {
                let handle =
                    api.register_android_plugin("com.wenbun.learn", "AndroidSettingsPlugin")?;
                app.manage(AndroidSettings(handle));
                Ok(())
            })
            .build()
    }

    pub async fn open(app: &tauri::AppHandle) -> Result<(), String> {
        app.state::<AndroidSettings<tauri::Wry>>()
            .0
            .run_mobile_plugin_async::<()>("openAppSettings", ())
            .await
            .map_err(|error| error.to_string())
    }
}

#[tauri::command]
async fn open_android_app_settings(_app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        android_settings::open(&_app).await
    }
    #[cfg(not(target_os = "android"))]
    {
        Err("App settings are only available on Android.".into())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_opener::init());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(android_settings::init());
    builder
        .invoke_handler(tauri::generate_handler![greet, open_android_app_settings])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
