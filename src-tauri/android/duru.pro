# 화면(JavaScript)이 부르는 함수는 이름을 바꾸거나 지우지 않는다
-keepclassmembers class com.openduru.app.DuruBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.openduru.app.MainActivity { *; }
