package dev.freecode.app.core

object BootstrapNative {
    init {
        System.loadLibrary("termux-bootstrap")
    }

    external fun getZip(): ByteArray
}
