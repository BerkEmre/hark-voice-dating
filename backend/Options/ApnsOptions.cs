namespace Hark.Api.Options;

public sealed class ApnsOptions
{
    public const string SectionName = "Apns";

    public string TeamId { get; set; } = string.Empty;
    public string KeyId { get; set; } = string.Empty;
    public string BundleId { get; set; } = "com.pysko.app";
    public string? PrivateKeyPath { get; set; }
    public string? PrivateKeyPem { get; set; }
    public bool UseSandbox { get; set; } = false;
}
