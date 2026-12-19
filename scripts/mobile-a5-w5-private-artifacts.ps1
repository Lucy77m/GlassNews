# Test-only owner-scoped storage for one-shot A5 device fixtures, not application code.
function Get-W5PrivateArtifactSids {
  if(!$IsWindows){throw 'The dedicated device fixture requires Windows NTFS ACLs.'}
  $ownerSid=[Security.Principal.WindowsIdentity]::GetCurrent().User
  $systemSid=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  if(!$ownerSid -or $ownerSid.Value -ceq $systemSid.Value){
    throw 'Use an individual Windows account for the dedicated device fixture.'
  }
  return $ownerSid,$systemSid
}

function Assert-W5PrivateArtifactDirectory {
  param([Parameter(Mandatory)][string]$Path)
  $sids=@(Get-W5PrivateArtifactSids)
  $item=Get-Item -LiteralPath $Path -Force
  if(!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){
    throw 'The fixture artifact directory must be a real, non-reparse directory.'
  }
  $sections=[Security.AccessControl.AccessControlSections]'Access,Owner'
  $acl=[IO.FileSystemAclExtensions]::GetAccessControl([IO.DirectoryInfo]::new($item.FullName),$sections)
  $grants=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
  if(!$acl.AreAccessRulesProtected -or
    $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -cne $sids[0].Value -or
    $grants.Count -ne 2){
    throw 'Fixture artifacts require an owner-only protected ACL (current Windows account and SYSTEM).'
  }
  foreach($sid in $sids){
    $matching=@($grants|Where-Object {$_.IdentityReference.Value -ceq $sid.Value})
    if($matching.Count -ne 1){throw 'The fixture artifact ACL has an unexpected principal.'}
    $rule=$matching[0]
    if($rule.IsInherited -or $rule.AccessControlType -ne 'Allow' -or
      $rule.FileSystemRights -ne [Security.AccessControl.FileSystemRights]::FullControl -or
      $rule.InheritanceFlags -ne [Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit' -or
      $rule.PropagationFlags -ne 'None'){
      throw 'The fixture artifact ACL must confer only inheritable owner and SYSTEM rights.'
    }
  }
}

function New-W5PrivateArtifactDirectory {
  param([Parameter(Mandatory)][string]$Path)
  $sids=@(Get-W5PrivateArtifactSids)
  if(Test-Path -LiteralPath $Path){throw 'Fixture artifacts never replace an existing directory.'}
  $parent=Split-Path -Path $Path -Parent
  if(!(Test-Path -LiteralPath $parent -PathType Container)){
    throw 'Create the ordinary artifacts/mobile-a5/w5 parent before running the dedicated device fixture.'
  }
  $parentItem=Get-Item -LiteralPath $parent -Force
  if($parentItem.Attributes -band [IO.FileAttributes]::ReparsePoint){
    throw 'The fixture output parent cannot be a reparse directory.'
  }
  $acl=[Security.AccessControl.DirectorySecurity]::new()
  $acl.SetOwner($sids[0])
  $acl.SetAccessRuleProtection($true,$false)
  foreach($sid in $sids){
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
      $sid,[Security.AccessControl.FileSystemRights]::FullControl,
      [Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit',
      [Security.AccessControl.PropagationFlags]::None,[Security.AccessControl.AccessControlType]::Allow))
  }
  # Apply the ACL at creation, before any child or handoff bytes are written.
  [IO.FileSystemAclExtensions]::Create([IO.DirectoryInfo]::new($Path),$acl)
  Assert-W5PrivateArtifactDirectory -Path $Path
}
